import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { tsImport } from 'tsx/esm/api';
import { startFakeIssuer } from './fake-oidc-issuer.mjs';
import { runSuite } from './identity-harness.mjs';
import { invokedDirectly, LOCAL_API_URL } from './local-stack.mjs';
import { FAKE_AUTH_PROVIDER, FAKE_CLIENT_ID, FAKE_ISSUER_PORT, FAKE_ISSUER_URL, REPLAY_API_URL } from './replay-project.mjs';

// MB-1 box 1, Google and Apple (PRD 5.1). Sign-in and linking go through the app's own adapter
// (apps/mobile/src/data/identity-providers.ts) and the real Supabase JS client, against local Supabase Auth. The local test
// configuration replaces each platform SDK with a credential source backed by a local fake OIDC issuer, which Auth reaches
// through its generic OIDC slot; the replay project (replay-project.mjs) configures that slot and manual linking. The shared
// stack at 55321 has neither, so this suite refuses it. Proven here: a new provider identity creates its own account; a
// verified email that matches an existing account is never merged into it; an unverified provider email gets a separate,
// unverified account that cannot write cloud data; linking needs the signed-in, activated account's explicit request.

const ADAPTER = new URL('../../apps/mobile/src/data/identity-providers.ts', import.meta.url).href;
// The app package is CommonJS, so tsx returns its exports under `default`.
const loadAdapter = async () => { const mod = await tsImport(ADAPTER, import.meta.url); return mod.createProviderAdapter ?? mod.default.createProviderAdapter; };
const nonceTools = { randomHex: (bytes) => randomBytes(bytes).toString('hex'), sha256Hex: async (text) => createHash('sha256').update(text).digest('hex') };
const adult = { p_name: 'Provider fixture', p_dob: '1990-05-01', p_timezone: 'Asia/Kolkata', p_locale: 'en' };

export async function suite({ target, h, check }) {
  if (target.apiUrl === LOCAL_API_URL) throw new Error('The provider suite needs the replay project\'s fake issuer; it never runs on the shared stack');
  const createProviderAdapter = await loadAdapter();
  const issuer = await startFakeIssuer({ port: FAKE_ISSUER_PORT, issuer: FAKE_ISSUER_URL, audience: FAKE_CLIENT_ID });
  try {
    const notices = (await h.call('/rest/v1/notice_versions?select=notice,version&order=published_at.desc')).data;
    const terms = notices.find((row) => row.notice === 'terms').version; const privacy = notices.find((row) => row.notice === 'privacy').version;
    let sub = 0;
    /** A member's provider account at the fake issuer: what the Google or Apple sheet would return for them. */
    const providerAccount = (email, emailVerified = true) => ({ sub: `${h.runId}-${++sub}`, email, emailVerified });
    function session(account) {
      const client = createClient(target.apiUrl, target.publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const source = async ({ hashedNonce }) => ({ idToken: issuer.idToken({ ...account, nonce: hashedNonce }) });
      const configuration = { google: { authProvider: FAKE_AUTH_PROVIDER, credential: source }, apple: { authProvider: FAKE_AUTH_PROVIDER, credential: source } };
      const beginLink = async (provider) => client.rpc('begin_identity_link_v1', { p_provider: provider });
      return { client, adapter: createProviderAdapter(configuration, client.auth, beginLink, nonceTools) };
    }
    const userOf = async (client) => { const { data } = await client.auth.getUser(); if (data.user) h.track(data.user.id); return data.user; };
    const identities = async (id) => (await h.call(`/auth/v1/admin/users/${id}`, { admin: true })).data?.identities?.map((i) => i.provider).sort() ?? [];

    for (const provider of ['google', 'apple']) {
      await check(`${provider} sign-in through the adapter creates a new account for a new email`, async () => {
        const { client, adapter } = session(providerAccount(h.email(`${provider}-new`)));
        assert.deepEqual(await adapter.signIn(provider), { status: 'signed_in' });
        const user = await userOf(client);
        assert.deepEqual(await identities(user.id), [FAKE_AUTH_PROVIDER]);
        assert.ok(user.email_confirmed_at, 'a verified provider email is not marked verified');
        const done = await client.rpc('complete_onboarding_v1', { ...adult, p_terms: terms, p_privacy: privacy });
        assert.equal(done.error, null, done.error?.message);
      });
    }

    const existing = await h.confirmedAccount('existing');
    await check('a provider email that matches an existing account is not merged into it', async () => {
      const before = await identities(existing.id);
      const { client, adapter } = session(providerAccount(existing.email));
      assert.deepEqual(await adapter.signIn('google'), { status: 'account_exists' });
      assert.equal((await client.auth.getSession()).data.session, null, 'a session was issued');
      assert.deepEqual(await identities(existing.id), before, 'the provider identity was added to the existing account');
    });
    await check('an unverified provider email that matches an existing account signs in to nothing and is not merged', async () => {
      const before = await identities(existing.id);
      const { client, adapter } = session(providerAccount(existing.email, false));
      assert.deepEqual(await adapter.signIn('apple'), { status: 'failed', reason: 'provider_email_needs_verification' });
      assert.equal((await client.auth.getSession()).data.session, null, 'a session was issued');
      assert.deepEqual(await identities(existing.id), before, 'the provider identity was added to the existing account');
    });
    await check('an unverified provider email gets no session until the address is verified', async () => {
      const address = h.email('unverified');
      const { client, adapter } = session(providerAccount(address, false));
      assert.deepEqual(await adapter.signIn('apple'), { status: 'failed', reason: 'provider_email_needs_verification' });
      assert.equal((await client.auth.getSession()).data.session, null, 'a session was issued for an unverified email');
      const created = await h.userIdByEmail(address);
      if (created) {
        h.track(created);
        const user = (await h.call(`/auth/v1/admin/users/${created}`, { admin: true })).data;
        assert.equal(user.email_confirmed_at ?? null, null, 'an unverified provider email was marked verified');
      }
    });

    // Linking: the existing (email) account signs in, activates, and links a provider it asked for on this session.
    const member = session(providerAccount(existing.email));
    const login = await member.client.auth.signInWithPassword({ email: existing.email, password: existing.password });
    assert.equal(login.error, null, login.error?.message);
    await check('a signed-in account that is not activated cannot start a link', async () => {
      assert.deepEqual(await member.adapter.link('google'), { status: 'not_allowed', reason: '42501' });
    });
    const activated = await member.client.rpc('complete_onboarding_v1', { ...adult, p_terms: terms, p_privacy: privacy });
    assert.equal(activated.error, null, activated.error?.message);
    await check('an identity link without this session\'s request is refused even with a valid session', async () => {
      const raw = nonceTools.randomHex(16);
      const direct = await member.client.auth.linkIdentity({ provider: FAKE_AUTH_PROVIDER, token: issuer.idToken({ ...providerAccount(h.email('direct')), nonce: await nonceTools.sha256Hex(raw) }), nonce: raw });
      assert.ok(direct.error, 'the link was accepted without a request');
      assert.deepEqual(await identities(existing.id), ['email']);
    });
    await check('a request to link one provider does not allow linking another', async () => {
      const other = await member.client.rpc('begin_identity_link_v1', { p_provider: 'apple' });
      assert.equal(other.error, null, other.error?.message);
      const raw = nonceTools.randomHex(16);
      const direct = await member.client.auth.linkIdentity({ provider: FAKE_AUTH_PROVIDER, token: issuer.idToken({ ...providerAccount(h.email('other-provider')), nonce: await nonceTools.sha256Hex(raw) }), nonce: raw });
      assert.ok(direct.error, `the link was accepted under another provider's request`);
      assert.deepEqual(await identities(existing.id), ['email']);
    });
    await check('the activated account links the provider through the adapter after asking for it', async () => {
      assert.deepEqual(await member.adapter.link('google'), { status: 'linked' });
      assert.deepEqual(await identities(existing.id), ['email', FAKE_AUTH_PROVIDER].sort());
    });
    await check('the linked provider then signs in to the same account', async () => {
      // The same provider subject as the linked identity, as the provider sheet would return it.
      const linked = (await h.call(`/auth/v1/admin/users/${existing.id}`, { admin: true })).data.identities.find((i) => i.provider === FAKE_AUTH_PROVIDER);
      const same = session({ sub: linked.identity_data.sub, email: existing.email, emailVerified: true });
      assert.deepEqual(await same.adapter.signIn('google'), { status: 'signed_in' });
      assert.equal((await userOf(same.client)).id, existing.id);
    });
    await check('a provider already linked cannot be linked again', async () => {
      assert.deepEqual(await member.adapter.link('google'), { status: 'already_linked', reason: '23505' });
    });
    const stranger = await h.confirmedAccount('stranger');
    await check('an identity that belongs to another account is never moved to the caller', async () => {
      const strangerSession = session(providerAccount(stranger.email));
      const signedIn = await strangerSession.client.auth.signInWithPassword({ email: stranger.email, password: stranger.password });
      assert.equal(signedIn.error, null);
      assert.equal((await strangerSession.client.rpc('complete_onboarding_v1', { ...adult, p_terms: terms, p_privacy: privacy })).error, null);
      const linked = (await h.call(`/auth/v1/admin/users/${existing.id}`, { admin: true })).data.identities.find((i) => i.provider === FAKE_AUTH_PROVIDER);
      const thief = createClient(target.apiUrl, target.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
      await thief.auth.signInWithPassword({ email: stranger.email, password: stranger.password });
      const source = async ({ hashedNonce }) => ({ idToken: issuer.idToken({ sub: linked.identity_data.sub, email: existing.email, emailVerified: true, nonce: hashedNonce }) });
      const adapter = createProviderAdapter({ google: { authProvider: FAKE_AUTH_PROVIDER, credential: source }, apple: { authProvider: FAKE_AUTH_PROVIDER, credential: source } }, thief.auth, async (p) => thief.rpc('begin_identity_link_v1', { p_provider: p }), nonceTools);
      const outcome = await adapter.link('google');
      assert.notEqual(outcome.status, 'linked', 'another account\'s identity was moved');
      assert.deepEqual(await identities(stranger.id), ['email']);
      assert.deepEqual(await identities(existing.id), ['email', FAKE_AUTH_PROVIDER].sort());
    });
    await check('a cancelled provider sheet changes nothing', async () => {
      const client = createClient(target.apiUrl, target.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const cancelled = async () => null;
      const adapter = createProviderAdapter({ google: { authProvider: FAKE_AUTH_PROVIDER, credential: cancelled }, apple: { authProvider: FAKE_AUTH_PROVIDER, credential: cancelled } }, client.auth, async () => ({ error: null }), nonceTools);
      assert.deepEqual(await adapter.signIn('apple'), { status: 'cancelled' });
    });
  } finally {
    await issuer.close();
  }
}

export const main = (options) => runSuite('identity providers', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl = REPLAY_API_URL] = process.argv.slice(2);
  if (!projectDir) { process.stderr.write('usage: node scripts/backend/verify-identity-providers.mjs <replay project directory> [api url]\n'); process.exitCode = 1; }
  else process.exitCode = await main({ projectDir, expectedApiUrl });
}
