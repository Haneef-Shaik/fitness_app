import { randomUUID } from 'node:crypto';
import { JOURNEY_API_URL } from './config.mjs';

// A clean, synthetic adult account on the journey replay, made through the auth admin API and the member's own RPCs
// (the same path scripts/backend/verify-onboarding.mjs proves): created, confirmed, activated and taken through every
// personal setup step, so the app opens on Today. Each run gets a new account (PRD 25: clean test accounts).

/** The setup answers, in the server's step order (private.save_setup_step). */
export const SETUP_STEPS = Object.freeze([
  ['units', { weightUnit: 'kg', lengthUnit: 'cm', timezone: 'Asia/Kolkata' }],
  ['experience', { experience: 'returning' }],
  ['schedule', { trainingDays: 3, equipment: ['full_gym'] }],
  ['goal', { goal: 'strength' }],
  ['body', { activity: 'moderate' }],
]);

/** A run's account: a reserved .invalid address and a letters-and-digits password (adb input mangles symbols). */
export function accountFor(run, label) {
  if (!/^[a-z0-9-]{1,40}$/.test(`${run}-${label}`)) throw new Error('run and label must be plain');
  return {
    email: `qa11-${label}-${run}@example.invalid`,
    password: `${randomUUID().replaceAll('-', '')}Aa1`,
  };
}

export function seeder({ apiUrl, publishableKey, secretKey }, send = globalThis.fetch) {
  if (apiUrl !== JOURNEY_API_URL) throw new Error(`Seeding only on ${JOURNEY_API_URL}; refusing`);
  async function call(path, { method = 'GET', body, token, admin = false } = {}) {
    const response = await send(apiUrl + path, {
      method,
      headers: {
        apikey: admin ? secretKey : publishableKey,
        ...(token || admin ? { Authorization: `Bearer ${token ?? secretKey}` } : {}),
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok)
      throw new Error(`${method} ${path.split('?')[0]} failed with ${response.status}`);
    return data;
  }
  return {
    call,
    /** Creates the account and takes it to setup `done`. Returns its id, email and password. */
    async adult(run, label = 'member', name = 'QA11 Journey Member') {
      const { email, password } = accountFor(run, label);
      const created = await call('/auth/v1/admin/users', {
        method: 'POST',
        admin: true,
        body: { email, password, email_confirm: true },
      });
      const login = await call('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { email, password },
      });
      const token = login.access_token;
      await call('/rest/v1/rpc/complete_onboarding', {
        method: 'POST',
        token,
        body: {
          p_name: name,
          p_dob: '1995-01-01',
          p_timezone: 'Asia/Kolkata',
          p_locale: 'en',
          p_terms: 'qa11-journey',
          p_privacy: 'qa11-journey',
        },
      });
      let profile = null;
      for (const [step, answers] of SETUP_STEPS)
        profile = await call('/rest/v1/rpc/save_setup_step_v1', {
          method: 'POST',
          token,
          body: { p_step: step, p_answers: answers },
        });
      if (profile?.setup_step !== 'done')
        throw new Error(`setup ended at ${profile?.setup_step ?? 'nothing'}, not done`);
      return { id: created.id, email, password };
    },
  };
}
