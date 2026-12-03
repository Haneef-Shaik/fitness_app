import assert from 'node:assert/strict';
import { brief, runSuite } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';

// MB-1 box 2 (PRD 5.2, 22.2): the server refuses under-18 dates of birth using the member's local date, records the notice
// versions and an append-only acceptance event for each, and keeps personal-setup progress on the server so a killed app
// resumes at the right step. Also checks preferences (PRD 5.3). Every account is synthetic and removed afterwards.

const localToday = (zone) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
/** `date` minus whole years, with Postgres's rule for 29 February (it becomes the 28th). */
export function yearsBefore(date, years) {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y - years, m, 0)).getUTCDate();
  return `${String(y - years).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
export const dayAfter = (date) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const code = (result) => result.data?.code ?? result.data?.error_code;

export async function suite({ h, check }) {
  const notices = await h.call(
    '/rest/v1/notice_versions?select=notice,version,published_at&order=published_at.desc,version.desc',
  );
  await check('the current notice versions are readable before sign-in', async () => {
    assert.equal(notices.status, 200, brief(notices));
    assert.ok(
      notices.data.some((row) => row.notice === 'terms') &&
        notices.data.some((row) => row.notice === 'privacy'),
    );
  });
  await check('notice versions cannot be written without the service role', async () => {
    const insert = await h.call('/rest/v1/notice_versions', {
      method: 'POST',
      body: { notice: 'terms', version: 'forged', published_at: new Date().toISOString() },
    });
    assert.ok([401, 403].includes(insert.status), brief(insert));
    const anonEvents = await h.call('/rest/v1/consent_events?select=id');
    assert.ok(
      [401, 403].includes(anonEvents.status) ||
        (anonEvents.status === 200 && anonEvents.data.length === 0),
      brief(anonEvents),
    );
  });
  const terms = notices.data.find((row) => row.notice === 'terms').version;
  const privacy = notices.data.find((row) => row.notice === 'privacy').version;
  const activate = (token, overrides = {}) =>
    h.rpc(
      'complete_onboarding_v1',
      {
        p_name: 'Onboarding fixture',
        p_dob: '1990-05-01',
        p_timezone: 'Asia/Kolkata',
        p_locale: 'en',
        p_terms: terms,
        p_privacy: privacy,
        ...overrides,
      },
      token,
    );
  const profile = async (token) =>
    (await h.call('/rest/v1/profiles?select=*', { token })).data?.[0] ?? null;

  // Adult check on the member's local date. Kiritimati (UTC+14) is always one or two dates ahead of Pago Pago (UTC-11).
  const member = await h.confirmedAccount('adult');
  const token = await h.token(member);
  const kiritimati = 'Pacific/Kiritimati';
  const pagoPago = 'Pacific/Pago_Pago';
  const eighteenInKiritimati = yearsBefore(localToday(kiritimati), 18);
  await check(
    'a date of birth 18 years before today in Kiritimati is still under 18 in Pago Pago',
    async () => {
      const refused = await activate(token, { p_dob: eighteenInKiritimati, p_timezone: pagoPago });
      assert.equal(refused.status, 400, brief(refused));
      assert.equal(code(refused), '22023');
      assert.match(refused.data?.message ?? '', /at least 18/);
    },
  );
  await check("one day short of 18 in the member's own zone is refused", async () => {
    const refused = await activate(token, {
      p_dob: dayAfter(yearsBefore(localToday('Asia/Kolkata'), 18)),
    });
    assert.equal(code(refused), '22023', brief(refused));
  });
  await check(
    'the legacy onboarding RPC records no consent event for a version that was never published',
    async () => {
      const legacy = await h.confirmedAccount('legacy');
      const legacyToken = await h.token(legacy);
      const done = await h.rpc(
        'complete_onboarding',
        {
          p_name: 'Legacy',
          p_dob: '1990-05-01',
          p_timezone: 'Asia/Kolkata',
          p_locale: 'en',
          p_terms: 'x',
          p_privacy: 'x',
        },
        legacyToken,
      );
      assert.equal(done.ok, true, brief(done));
      assert.deepEqual(
        (
          await h.call(`/rest/v1/consent_events?owner_id=eq.${legacy.id}&select=id`, {
            admin: true,
          })
        ).data,
        [],
      );
    },
  );
  await check('the legacy onboarding RPC refuses under-18 too', async () => {
    const refused = await h.rpc(
      'complete_onboarding',
      {
        p_name: 'Legacy',
        p_dob: dayAfter(yearsBefore(localToday('Asia/Kolkata'), 18)),
        p_timezone: 'Asia/Kolkata',
        p_locale: 'en',
        p_terms: 'x',
        p_privacy: 'x',
      },
      token,
    );
    assert.equal(code(refused), '22023', brief(refused));
  });
  await check('a notice version that is not the current one is refused', async () => {
    const refused = await activate(token, { p_terms: 'not-the-current-terms' });
    assert.equal(code(refused), '22023', brief(refused));
    assert.match(refused.data?.message ?? '', /current terms/);
    assert.equal(
      code(await activate(token, { p_privacy: 'not-the-current-privacy' })),
      '22023',
      'a privacy version that is not current was accepted',
    );
  });
  await check('a missing date of birth or time zone is refused', async () => {
    for (const overrides of [{ p_dob: null }, { p_timezone: null }, { p_timezone: 'Mars/Phobos' }])
      assert.equal(code(await activate(token, overrides)), '22023', JSON.stringify(overrides));
  });
  await check('a refused activation leaves no profile and no consent event', async () => {
    assert.equal(await profile(token), null);
    assert.deepEqual(
      (await h.call(`/rest/v1/consent_events?owner_id=eq.${member.id}&select=id`, { admin: true }))
        .data,
      [],
    );
  });
  let activated;
  await check("exactly 18 today in the member's zone activates", async () => {
    activated = await activate(token, { p_dob: eighteenInKiritimati, p_timezone: kiritimati });
    assert.equal(activated.ok, true, brief(activated));
  });

  const events = async () =>
    (
      await h.call(
        `/rest/v1/consent_events?owner_id=eq.${member.id}&select=id,purpose,version,decision,source&order=purpose`,
        { admin: true },
      )
    ).data;
  await check(
    'the accepted notice versions are recorded on the profile and as consent events',
    async () => {
      const row = await profile(token);
      assert.equal(row.terms_version, terms);
      assert.equal(row.privacy_version, privacy);
      assert.deepEqual(
        (await events()).map(({ purpose, version, decision, source }) => ({
          purpose,
          version,
          decision,
          source,
        })),
        [
          { purpose: 'privacy', version: privacy, decision: 'accepted', source: 'onboarding' },
          { purpose: 'terms', version: terms, decision: 'accepted', source: 'onboarding' },
        ],
      );
    },
  );
  await check('a retried activation records nothing twice', async () => {
    const retry = await activate(token);
    assert.equal(retry.ok, true, brief(retry));
    assert.equal((await events()).length, 2);
  });
  await check('the member reads their own consent events', async () => {
    const own = await h.call('/rest/v1/consent_events?select=purpose', { token });
    assert.equal(own.status, 200, brief(own));
    assert.equal(own.data.length, 2);
  });
  await check('consent events cannot be written, edited or deleted by the member', async () => {
    const insert = await h.call('/rest/v1/consent_events', {
      method: 'POST',
      token,
      body: {
        owner_id: member.id,
        purpose: 'marketing',
        version: 'x',
        decision: 'accepted',
        source: 'settings',
      },
    });
    assert.equal(insert.status, 403, brief(insert));
    const [first] = await events();
    const edit = await h.call(`/rest/v1/consent_events?id=eq.${first.id}`, {
      method: 'PATCH',
      token,
      body: { version: 'edited' },
    });
    assert.ok(edit.status === 403 || (edit.status === 200 && edit.data.length === 0), brief(edit));
    const remove = await h.call(`/rest/v1/consent_events?id=eq.${first.id}`, {
      method: 'DELETE',
      token,
    });
    assert.ok(
      remove.status === 403 || (remove.status === 200 && remove.data.length === 0),
      brief(remove),
    );
    assert.equal((await events()).length, 2);
  });
  await check('consent events are append-only even for the service role', async () => {
    const [first] = await events();
    const edit = await h.call(`/rest/v1/consent_events?id=eq.${first.id}`, {
      method: 'PATCH',
      admin: true,
      body: { version: 'edited' },
    });
    assert.equal(code(edit), '42501', brief(edit));
    assert.equal(edit.data?.message, 'Consent events are append-only');
    const remove = await h.call(`/rest/v1/consent_events?id=eq.${first.id}`, {
      method: 'DELETE',
      admin: true,
    });
    assert.equal(code(remove), '42501', brief(remove));
    assert.equal(remove.data?.message, 'Consent events are append-only');
    assert.equal((await events()).length, 2);
  });
  await check(
    'the account status is active for an activated member and none before activation',
    async () => {
      const own = await h.rpc('account_status_v1', {}, token);
      assert.equal(own.data, 'active', brief(own));
      const fresh = await h.confirmedAccount('status');
      const freshToken = await h.token(fresh);
      assert.equal((await h.rpc('account_status_v1', {}, freshToken)).data, 'none');
      const anonymous = await h.rpc('account_status_v1', {});
      assert.ok([401, 403].includes(anonymous.status), brief(anonymous));
    },
  );
  let peer;
  let peerBefore;
  const peerProfile = async () =>
    (
      await h.call(
        `/rest/v1/profiles?id=eq.${peer.id}&select=weight_unit,length_unit,timezone,weekly_goal,setup_step,setup_answers`,
        { admin: true },
      )
    ).data?.[0];
  await check("a member never reads another member's consent events", async () => {
    peer = await h.confirmedAccount('peer');
    const peerToken = await h.token(peer);
    assert.equal((await activate(peerToken)).ok, true);
    const seen = await h.call('/rest/v1/consent_events?select=owner_id', { token: peerToken });
    assert.equal(seen.status, 200, brief(seen));
    assert.equal(seen.data.length, 2);
    assert.ok(
      seen.data.every((row) => row.owner_id === peer.id),
      "a member read another member's consent events",
    );
    assert.deepEqual(
      (
        await h.call(`/rest/v1/consent_events?owner_id=eq.${member.id}&select=id`, {
          token: peerToken,
        })
      ).data,
      [],
    );
    peerBefore = await peerProfile();
  });

  // Resumable personal setup: progress lives on the server, so a killed app (a new session, nothing kept in memory) resumes.
  const step = (t, name, answers) =>
    h.rpc('save_setup_step_v1', { p_step: name, p_answers: answers }, t);
  await check('a new account starts personal setup at units', async () =>
    assert.equal((await profile(token)).setup_step, 'units'),
  );
  await check('setup refuses to skip ahead, even by one step', async () => {
    assert.equal(code(await step(token, 'goal', { goal: 'strength' })), '22023');
    assert.equal(code(await step(token, 'experience', { experience: 'new' })), '22023');
  });
  await check('setup refuses answers outside the contract', async () => {
    assert.equal(
      code(
        await step(token, 'units', {
          weightUnit: 'stone',
          lengthUnit: 'cm',
          timezone: 'Asia/Kolkata',
        }),
      ),
      '22023',
    );
    assert.equal(
      code(
        await step(token, 'units', {
          weightUnit: 'kg',
          lengthUnit: 'cm',
          timezone: 'Asia/Kolkata',
          extra: true,
        }),
      ),
      '22023',
    );
  });
  await check('saved setup steps advance the resume point', async () => {
    assert.equal(
      (
        await step(token, 'units', {
          weightUnit: 'lb',
          lengthUnit: 'in',
          timezone: 'America/New_York',
        })
      ).ok,
      true,
    );
    const saved = await step(token, 'experience', { experience: 'returning' });
    assert.equal(saved.ok, true, brief(saved));
    assert.equal(saved.data.setup_step, 'schedule');
  });
  const afterKill = await h.token(member); // a fresh sign-in: the old process and its session are gone
  await check(
    'after a kill, a new session resumes at the next unanswered step with earlier answers kept',
    async () => {
      const row = await profile(afterKill);
      assert.equal(row.setup_step, 'schedule');
      assert.deepEqual(row.setup_answers, {
        units: { weightUnit: 'lb', lengthUnit: 'in', timezone: 'America/New_York' },
        experience: { experience: 'returning' },
      });
      assert.equal(row.weight_unit, 'lb');
      assert.equal(row.length_unit, 'in');
      assert.equal(row.timezone, 'America/New_York');
    },
  );
  await check(
    'repeating an answered step after a lost response does not move the resume point back',
    async () => {
      const repeat = await step(afterKill, 'experience', { experience: 'experienced' });
      assert.equal(repeat.ok, true, brief(repeat));
      assert.equal(repeat.data.setup_step, 'schedule');
      assert.equal(repeat.data.setup_answers.experience.experience, 'experienced');
      const earlier = await step(afterKill, 'units', {
        weightUnit: 'lb',
        lengthUnit: 'in',
        timezone: 'America/New_York',
      });
      assert.equal(earlier.ok, true, brief(earlier));
      assert.equal(earlier.data.setup_step, 'schedule');
    },
  );
  await check(
    'missing, null or malformed answers are refused and do not move the resume point',
    async () => {
      const refused = [
        ['experience', {}],
        ['experience', { experience: null }],
        ['schedule', { trainingDays: 4 }],
        ['schedule', { trainingDays: 4.5, equipment: ['barbell'] }],
        ['schedule', { trainingDays: '4', equipment: ['barbell'] }],
        ['schedule', { trainingDays: 4, equipment: ['barbell', 'barbell'] }],
        ['schedule', { trainingDays: 4, equipment: [] }],
        ['schedule', null],
        ['units', { weightUnit: null, lengthUnit: 'cm', timezone: 'Asia/Kolkata' }],
      ];
      for (const [name, answers] of refused)
        assert.equal(
          code(await step(afterKill, name, answers)),
          '22023',
          `${name} ${JSON.stringify(answers)}`,
        );
      assert.equal((await profile(afterKill)).setup_step, 'schedule');
    },
  );
  await check(
    'the remaining steps, with the optional body step skipped, finish setup',
    async () => {
      assert.equal(
        (
          await step(afterKill, 'schedule', {
            trainingDays: 4,
            equipment: ['dumbbells', 'barbell'],
          })
        ).data?.weekly_goal,
        4,
      );
      assert.equal(code(await step(afterKill, 'goal', { goal: null })), '22023');
      assert.equal((await step(afterKill, 'goal', { goal: 'strength' })).data?.setup_step, 'body');
      for (const answers of [
        { activity: null },
        { heightCm: null },
        { heightCm: 300 },
        { activity: 'extreme' },
      ])
        assert.equal(
          code(await step(afterKill, 'body', answers)),
          '22023',
          JSON.stringify(answers),
        );
      assert.equal((await profile(afterKill)).setup_step, 'body');
      const done = await step(afterKill, 'body', {});
      assert.equal(done.data?.setup_step, 'done', brief(done));
      assert.deepEqual(
        await peerProfile(),
        peerBefore,
        "another member's profile changed when this member saved setup",
      );
      assert.equal(code(await step(afterKill, 'done', {})), '22023');
    },
  );

  // Preferences (PRD 5.3), including the language G14 needs.
  await check('preferences save language, units, theme and logger choices', async () => {
    const saved = await h.rpc(
      'update_preferences_v1',
      {
        p: {
          locale: 'hi',
          weightUnit: 'kg',
          theme: 'dark',
          restSeconds: 120,
          haptics: false,
          loggerFields: ['rpe', 'notes'],
          notifications: { workoutReminders: true },
        },
      },
      afterKill,
    );
    assert.equal(saved.ok, true, brief(saved));
    assert.equal(saved.data.locale, 'hi');
    assert.equal(saved.data.weight_unit, 'kg');
    assert.deepEqual(saved.data.preferences, {
      theme: 'dark',
      restSeconds: 120,
      haptics: false,
      loggerFields: ['rpe', 'notes'],
      notifications: { workoutReminders: true },
    });
  });
  await check('preferences outside the contract are refused and change nothing', async () => {
    for (const p of [
      { locale: 'fr' },
      { theme: 'neon' },
      { restSeconds: -1 },
      { restSeconds: 1.5 },
      { loggerFields: ['heartRate'] },
      { notifications: { sms: true } },
      { unknown: 1 },
      { theme: null },
      { locale: null },
      { notifications: null },
      { notifications: { restTimer: null } },
      { loggerFields: ['rpe', 'rpe'] },
      { loggerFields: ['rpe', 'rir', 'notes', 'tempo', 'rpe'] },
      { dashboardOrder: ['volume', 'volume'] },
      [],
      null,
    ]) {
      assert.equal(
        code(await h.rpc('update_preferences_v1', { p }, afterKill)),
        '22023',
        JSON.stringify(p),
      );
    }
    assert.equal((await profile(afterKill)).locale, 'hi');
  });
  await check(
    'a partial notification change keeps the other notification and preference choices',
    async () => {
      const saved = await h.rpc(
        'update_preferences_v1',
        { p: { notifications: { restTimer: false } } },
        afterKill,
      );
      assert.equal(saved.ok, true, brief(saved));
      assert.deepEqual(saved.data.preferences, {
        theme: 'dark',
        restSeconds: 120,
        haptics: false,
        loggerFields: ['rpe', 'notes'],
        notifications: { workoutReminders: true, restTimer: false },
      });
    },
  );
  await check(
    'an account that is not activated cannot save setup or preferences, and the RPCs act only on the caller',
    async () => {
      const other = await h.confirmedAccount('other');
      const otherToken = await h.token(other);
      assert.equal(
        code(await h.rpc('update_preferences_v1', { p: { locale: 'en' } }, otherToken)),
        '42501',
      );
      assert.equal(
        code(
          await step(otherToken, 'units', {
            weightUnit: 'kg',
            lengthUnit: 'cm',
            timezone: 'Asia/Kolkata',
          }),
        ),
        '42501',
      );
      assert.equal((await profile(afterKill)).locale, 'hi');
    },
  );
}

export const main = (options) => runSuite('onboarding', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
