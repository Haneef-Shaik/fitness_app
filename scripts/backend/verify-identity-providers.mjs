import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { tsImport } from 'tsx/esm/api';
import { startFakeIssuer } from './fake-oidc-issuer.mjs';
import { runSuite } from './identity-harness.mjs';
import { invokedDirectly, LOCAL_API_URL, localDatabase } from './local-stack.mjs';
import {
  FAKE_AUTH_PROVIDER,
  FAKE_CLIENT_ID,
  FAKE_ISSUER_PORT,
  FAKE_ISSUER_URL,
  REPLAY_API_URL,
} from './replay-project.mjs';

// MB-1 box 1, Google and Apple (PRD 5.1). Sign-in and linking go through the app's own adapter
// (apps/mobile/src/data/identity-providers.ts) and the real Supabase JS client, against local Supabase Auth. The local test
// configuration replaces each platform SDK with a credential source backed by a local fake OIDC issuer, which Auth reaches
// through its generic OIDC slot; the replay project (replay-project.mjs) configures that slot and manual linking. The shared
// stack at 55321 has neither, so this suite refuses it. Proven here: a new provider identity creates its own account; a
// verified email that matches an existing account is never merged into it, even while a link request is open; an
// unverified provider email gets no session; linking needs the signed-in, activated account's request for exactly that
// provider account, within ten minutes.

const ADAPTER = new URL('../../apps/mobile/src/data/identity-providers.ts', import.meta.url).href;
// The app package is CommonJS, so tsx returns its exports under `default`.
const loadAdapter = async () => {
  const mod = await tsImport(ADAPTER, import.meta.url);
  return mod.createProviderAdapter ?? mod.default.createProviderAdapter;
};
const nonceTools = {
  randomHex: (bytes) => randomBytes(bytes).toString('hex'),
  sha256Hex: async (text) => createHash('sha256').update(text).digest('hex'),
};
const adult = {
  p_name: 'Provider fixture',
  p_dob: '1990-05-01',
  p_timezone: 'Asia/Kolkata',
  p_locale: 'en',
};

export async function suite({ target, h, check, options }) {
  if (target.apiUrl === LOCAL_API_URL)
    throw new Error(
      "The provider suite needs the replay project's fake issuer; it never runs on the shared stack",
    );
  const db = localDatabase({
    projectDir: options.projectDir,
    expectedApiUrl: options.expectedApiUrl,
  });
  const createProviderAdapter = await loadAdapter();
  const issuer = await startFakeIssuer({
    port: FAKE_ISSUER_PORT,
    issuer: FAKE_ISSUER_URL,
    audience: FAKE_CLIENT_ID,
  });
  try {
    const notices = (
      await h.call(
        '/rest/v1/notice_versions?select=notice,version&order=published_at.desc,version.desc',
      )
    ).data;
    const terms = notices.find((row) => row.notice === 'terms').version;
    const privacy = notices.find((row) => row.notice === 'privacy').version;
    let sub = 0;
    /** A member's provider account at the fake issuer: what the Google or Apple sheet would return for them. */
    const providerAccount = (email, emailVerified = true) => ({
      sub: `${h.runId}-${++sub}`,
      email,
      emailVerified,
    });
    function session(account) {
      const client = createClient(target.apiUrl, target.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const source = async ({ hashedNonce }) => ({
        idToken: issuer.idToken({ ...account, nonce: hashedNonce }),
      });
      const configuration = {
        google: { authProvider: FAKE_AUTH_PROVIDER, credential: source },
        apple: { authProvider: FAKE_AUTH_PROVIDER, credential: source },
      };
      const beginLink = async (provider, subject) =>
        client.rpc('begin_identity_link_v1', { p_provider: provider, p_subject: subject });
      return {
        client,
        adapter: createProviderAdapter(configuration, client.auth, beginLink, nonceTools),
      };
    }
    const userOf = async (client) => {
      const { data } = await client.auth.getUser();
      if (data.user) h.track(data.user.id);
      return data.user;
    };
    /** Accounts other than `exceptId` that hold the address on the account or on any identity (Auth leaves the account's
     * own email empty for an unverified provider identity whose address is taken). */
    const accountsWithEmail = (address, exceptId = '00000000-0000-0000-0000-000000000000') => {
      assert.match(address, /^[a-z0-9.@-]+$/);
      assert.match(exceptId, /^[0-9a-f-]{36}$/);
      const out = db.psql([
        '-At',
        '-F',
        '|',
        '-c',
        `select u.id, u.email_confirmed_at is not null from auth.users u where u.id <> '${exceptId}' and (lower(u.email) = '${address}' or exists (select 1 from auth.identities i where i.user_id = u.id and lower(i.email) = '${address}'))`,
      ]);
      assert.equal(out.status, 0, out.stderr);
      return out.stdout
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [id, confirmed] = line.split('|');
          return { id, confirmed: confirmed === 't' };
        });
    };
    const identities = async (id) =>
      (await h.call(`/auth/v1/admin/users/${id}`, { admin: true })).data?.identities
        ?.map((i) => i.provider)
        .sort() ?? [];

    for (const provider of ['google', 'apple']) {
      await check(
        `${provider} sign-in through the adapter creates a new account for a new email`,
        async () => {
          const { client, adapter } = session(providerAccount(h.email(`${provider}-new`)));
          assert.deepEqual(await adapter.signIn(provider), { status: 'signed_in' });
          const user = await userOf(client);
          assert.deepEqual(await identities(user.id), [FAKE_AUTH_PROVIDER]);
          assert.ok(user.email_confirmed_at, 'a verified provider email is not marked verified');
          const done = await client.rpc('complete_onboarding_v1', {
            ...adult,
            p_terms: terms,
            p_privacy: privacy,
          });
          assert.equal(done.error, null, done.error?.message);
        },
      );
    }

    const existing = await h.confirmedAccount('existing');
    await check(
      'a provider email that matches an existing account is not merged into it',
      async () => {
        const before = await identities(existing.id);
        const { client, adapter } = session(providerAccount(existing.email));
        assert.deepEqual(await adapter.signIn('google'), { status: 'account_exists' });
        assert.equal((await client.auth.getSession()).data.session, null, 'a session was issued');
        assert.deepEqual(
          await identities(existing.id),
          before,
          'the provider identity was added to the existing account',
        );
      },
    );
    await check(
      'an unverified provider email that matches an existing account signs in to nothing and is not merged',
      async () => {
        const before = await identities(existing.id);
        const { client, adapter } = session(providerAccount(existing.email, false));
        assert.deepEqual(await adapter.signIn('apple'), {
          status: 'failed',
          reason: 'provider_email_needs_verification',
        });
        assert.equal((await client.auth.getSession()).data.session, null, 'a session was issued');
        assert.deepEqual(
          await identities(existing.id),
          before,
          'the provider identity was added to the existing account',
        );
        // Auth keeps a separate account, with no confirmed email, for the provider identity while it waits for verification.
        // It is removed here so the later checks see one account for the address, as a member would.
        for (const account of accountsWithEmail(existing.email, existing.id)) {
          assert.equal(
            account.confirmed,
            false,
            'the unverified provider account was marked verified',
          );
          const removed = await h.call(`/auth/v1/admin/users/${account.id}`, {
            method: 'DELETE',
            admin: true,
          });
          if (!removed.ok) h.track(account.id);
          assert.equal(
            removed.ok,
            true,
            `removing the pending account failed: HTTP ${removed.status}`,
          );
        }
      },
    );
    await check(
      'an unverified provider email gets no session and no verified account',
      async () => {
        const address = h.email('unverified');
        const { client, adapter } = session(providerAccount(address, false));
        assert.deepEqual(await adapter.signIn('apple'), {
          status: 'failed',
          reason: 'provider_email_needs_verification',
        });
        assert.equal(
          (await client.auth.getSession()).data.session,
          null,
          'a session was issued for an unverified email',
        );
        // Auth may keep an unconfirmed user for the address while it waits for verification; it must not be verified.
        for (const account of accountsWithEmail(address)) {
          h.track(account.id);
          assert.equal(
            account.confirmed,
            false,
            'an unverified provider email was marked verified',
          );
        }
      },
    );

    // Linking: the existing (email) account signs in, activates, and links a provider account it asked for.
    const member = session(providerAccount(existing.email));
    const login = await member.client.auth.signInWithPassword({
      email: existing.email,
      password: existing.password,
    });
    assert.equal(login.error, null, login.error?.message);
    const directLink = async (account) => {
      const raw = nonceTools.randomHex(16);
      return member.client.auth.linkIdentity({
        provider: FAKE_AUTH_PROVIDER,
        token: issuer.idToken({ ...account, nonce: await nonceTools.sha256Hex(raw) }),
        nonce: raw,
      });
    };
    const guardRefusal = (result) => {
      assert.equal(
        result.error?.status,
        500,
        `the link was not refused: ${result.error?.message ?? 'accepted'}`,
      );
      assert.equal(result.error.message, 'Error creating identity');
    };
    await check('a signed-in account that is not activated cannot start a link', async () => {
      assert.deepEqual(await member.adapter.link('google'), {
        status: 'not_allowed',
        reason: '42501',
      });
    });
    const activated = await member.client.rpc('complete_onboarding_v1', {
      ...adult,
      p_terms: terms,
      p_privacy: privacy,
    });
    assert.equal(activated.error, null, activated.error?.message);
    await check('email and phone cannot be requested as provider links', async () => {
      for (const provider of ['email', 'phone'])
        assert.equal(
          (
            await member.client.rpc('begin_identity_link_v1', {
              p_provider: provider,
              p_subject: 'x',
            })
          ).error?.code,
          '22023',
        );
    });
    await check(
      'an identity link without a request is refused even with a valid session',
      async () => {
        guardRefusal(await directLink(providerAccount(h.email('direct'))));
        assert.deepEqual(await identities(existing.id), ['email']);
      },
    );
    await check('a request to link one provider does not allow linking another', async () => {
      const account = providerAccount(h.email('other-provider'));
      assert.equal(
        (
          await member.client.rpc('begin_identity_link_v1', {
            p_provider: 'apple',
            p_subject: account.sub,
          })
        ).error,
        null,
      );
      guardRefusal(await directLink(account));
      assert.deepEqual(await identities(existing.id), ['email']);
    });
    await check(
      'a request for one provider account does not allow linking a different account of that provider',
      async () => {
        const asked = providerAccount(h.email('asked'));
        const other = providerAccount(h.email('other'));
        assert.equal(
          (
            await member.client.rpc('begin_identity_link_v1', {
              p_provider: FAKE_AUTH_PROVIDER,
              p_subject: asked.sub,
            })
          ).error,
          null,
        );
        guardRefusal(await directLink(other));
        assert.deepEqual(await identities(existing.id), ['email']);
      },
    );
    await check(
      'while a link request is open, a sign-in with another provider account of the same email is still not merged',
      async () => {
        const asked = providerAccount(h.email('asked-open'));
        assert.equal(
          (
            await member.client.rpc('begin_identity_link_v1', {
              p_provider: FAKE_AUTH_PROVIDER,
              p_subject: asked.sub,
            })
          ).error,
          null,
        );
        const { client, adapter } = session(providerAccount(existing.email));
        const outcome = await adapter.signIn('google');
        assert.deepEqual(outcome, { status: 'account_exists' }, JSON.stringify(outcome));
        assert.equal((await client.auth.getSession()).data.session, null, 'a session was issued');
        assert.deepEqual(await identities(existing.id), ['email']);
      },
    );
    await check('an expired link request is refused', async () => {
      const account = providerAccount(h.email('expired'));
      assert.equal(
        (
          await member.client.rpc('begin_identity_link_v1', {
            p_provider: FAKE_AUTH_PROVIDER,
            p_subject: account.sub,
          })
        ).error,
        null,
      );
      const aged = db.psql([
        '-At',
        '-c',
        `update private.identity_link_intents set expires_at = now() - interval '1 second' where user_id = '${existing.id}'`,
      ]);
      assert.equal(aged.status, 0, aged.stderr);
      guardRefusal(await directLink(account));
      assert.deepEqual(await identities(existing.id), ['email']);
    });
    await check(
      'the activated account links the provider account through the adapter after asking for it',
      async () => {
        assert.deepEqual(await member.adapter.link('google'), { status: 'linked' });
        assert.deepEqual(await identities(existing.id), ['email', FAKE_AUTH_PROVIDER].sort());
      },
    );
    const linkedSubject = (
      await h.call(`/auth/v1/admin/users/${existing.id}`, { admin: true })
    ).data.identities.find((i) => i.provider === FAKE_AUTH_PROVIDER)?.identity_data?.sub;
    await check('the linked provider account then signs in to the same account', async () => {
      const same = session({ sub: linkedSubject, email: existing.email, emailVerified: true });
      assert.deepEqual(await same.adapter.signIn('google'), { status: 'signed_in' });
      assert.equal((await userOf(same.client)).id, existing.id);
    });
    await check('a provider already linked cannot be linked again', async () => {
      assert.deepEqual(await member.adapter.link('google'), {
        status: 'already_linked',
        reason: '23505',
      });
    });
    const stranger = await h.confirmedAccount('stranger');
    await check(
      'an identity that belongs to another account is never moved to the caller',
      async () => {
        const thief = session({ sub: linkedSubject, email: existing.email, emailVerified: true });
        assert.equal(
          (
            await thief.client.auth.signInWithPassword({
              email: stranger.email,
              password: stranger.password,
            })
          ).error,
          null,
        );
        assert.equal(
          (
            await thief.client.rpc('complete_onboarding_v1', {
              ...adult,
              p_terms: terms,
              p_privacy: privacy,
            })
          ).error,
          null,
        );
        assert.deepEqual(await thief.adapter.link('google'), {
          status: 'already_linked',
          reason: 'identity_already_exists',
        });
        assert.deepEqual(await identities(stranger.id), ['email']);
        assert.deepEqual(await identities(existing.id), ['email', FAKE_AUTH_PROVIDER].sort());
      },
    );
    await check('a cancelled provider sheet changes nothing', async () => {
      const client = createClient(target.apiUrl, target.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const cancelled = async () => null;
      const adapter = createProviderAdapter(
        {
          google: { authProvider: FAKE_AUTH_PROVIDER, credential: cancelled },
          apple: { authProvider: FAKE_AUTH_PROVIDER, credential: cancelled },
        },
        client.auth,
        async () => ({ error: null }),
        nonceTools,
      );
      assert.deepEqual(await adapter.signIn('apple'), { status: 'cancelled' });
      assert.deepEqual(await adapter.link('apple'), { status: 'cancelled' });
    });
  } finally {
    await issuer.close();
  }
}

export const main = (options) => runSuite('identity providers', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl = REPLAY_API_URL] = process.argv.slice(2);
  if (!projectDir) {
    process.stderr.write(
      'usage: node scripts/backend/verify-identity-providers.mjs <replay project directory> [api url]\n',
    );
    process.exitCode = 1;
  } else process.exitCode = await main({ projectDir, expectedApiUrl });
}
