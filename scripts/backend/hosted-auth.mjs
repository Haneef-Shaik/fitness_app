import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { productionSettingsProblems, testOtps } from './auth-config.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';

// G13.test (D24): how the HOSTED projects' auth settings are set. This script has no live mode: it never calls a hosted
// Supabase project, reads no token and writes nothing. It builds the settings of one environment and prints the request body
// (Supabase Management API, PATCH /v1/projects/<ref>/config/auth) and the steps, for the owner to apply from the dashboard
// or with their own token. Check each field name against the API reference when you apply it; this build could not call it.
//   node scripts/backend/hosted-auth.mjs staging --expires 2027-02-15 --dry-run
//   node scripts/backend/hosted-auth.mjs production --dry-run
// STAGING takes its test numbers and codes from FITLOG_STAGING_TEST_OTP ("<number>=<code>,<number>=<code>", digits only, the
// number with its country code and no plus). They are the owner's own, never the local ones: config.toml is public, so a code
// committed there must not also open staging. Numbers print masked and codes never print. PRODUCTION carries no test number,
// no test OTP and no expiry for one, and the phone provider stays off until real SMS is approved (OW-5, G13).

/** A staging test number stops working on its expiry date; the date must be at most this many days away. */
export const MAX_STAGING_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const ENV_NAME = 'FITLOG_STAGING_TEST_OTP';
const PLACEHOLDER_SID = 'AC00000000000000000000000000000000';
const PLACEHOLDER_SERVICE = 'MG00000000000000000000000000000000';

/** The number as the output shows it: the country code and the last two digits. */
export function maskNumber(number) {
  return `${number.slice(0, 2)}${'•'.repeat(Math.max(0, number.length - 4))}${number.slice(-2)}`;
}

/** `<number>=<code>,...` as pairs. Messages never repeat a code. */
export function parseStagingOtps(text) {
  return String(text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [number, code] = part.split('=');
      if (!/^\d{8,15}$/.test(number ?? ''))
        throw new Error(
          `${ENV_NAME}: each entry needs a number of 8 to 15 digits, no plus sign, then = and a code`,
        );
      if (!/^\d{6}$/.test(code ?? ''))
        throw new Error(`${ENV_NAME}: the code for ${maskNumber(number)} must be six digits`);
      return { number, code };
    });
}

function expiryOf(expires, now) {
  if (!expires)
    throw new Error(
      'staging needs --expires YYYY-MM-DD: a test number must stop working before launch',
    );
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expires))
    throw new Error('--expires must be a date written YYYY-MM-DD');
  const end = new Date(`${expires}T23:59:59Z`);
  if (Number.isNaN(end.getTime()) || end.toISOString().slice(0, 10) !== expires)
    throw new Error('--expires must be a real date written YYYY-MM-DD');
  if (end <= now) throw new Error(`--expires ${expires} is not in the future`);
  if (end - now > MAX_STAGING_DAYS * DAY_MS)
    throw new Error(
      `--expires ${expires} is more than ${MAX_STAGING_DAYS} days away; choose a date before launch`,
    );
  return `${expires}T23:59:59Z`;
}

/** The settings shared by both environments: email carries a code as well as the link (the templates), at the repo's limits. */
const common = (templates) => ({
  external_email_enabled: true,
  mailer_autoconfirm: false,
  password_min_length: 12,
  mailer_otp_length: 6,
  ...(templates ?? {}),
});

/**
 * The auth settings of one hosted environment as the Management API names them. Pure: `otps`, `expires`, `now`, `localConfig`
 * (to refuse the public local numbers and code) and `templates` come from the caller.
 */
export function hostedAuthSettings(
  environment,
  { otps = [], expires, now = new Date(), localConfig = '', templates } = {},
) {
  if (environment === 'production') return { ...common(templates), external_phone_enabled: false };
  if (environment !== 'staging')
    throw new Error(`unknown environment ${environment}; use staging or production`);
  if (!otps.length) throw new Error(`staging needs its own test numbers in ${ENV_NAME}`);
  const valid = expiryOf(expires, now);
  const local = testOtps(localConfig).filter((entry) => entry.table === 'auth.sms.test_otp');
  for (const { number, code } of otps) {
    if (local.some((entry) => entry.number === number))
      throw new Error(
        `${maskNumber(number)} is a local number from config.toml, which is public; use your own`,
      );
    if (local.some((entry) => entry.code === code))
      throw new Error(
        `the code for ${maskNumber(number)} is the local code from config.toml, which is public; use your own`,
      );
  }
  return {
    ...common(templates),
    external_phone_enabled: true,
    sms_provider: 'twilio',
    sms_twilio_account_sid: PLACEHOLDER_SID,
    sms_twilio_message_service_sid: PLACEHOLDER_SERVICE,
    sms_template: 'Your FitLog code is {{ .Code }}',
    sms_otp_length: 6,
    sms_otp_exp: 300,
    sms_max_frequency: 60,
    sms_test_otp: otps.map(({ number, code }) => `${number}=${code}`).join(','),
    sms_test_otp_valid_until: valid,
  };
}

const redact = (settings) =>
  settings.sms_test_otp
    ? {
        ...settings,
        sms_test_otp: settings.sms_test_otp
          .split(',')
          .map((pair) => `${maskNumber(pair.split('=')[0])}=••••••`)
          .join(','),
      }
    : settings;

const STEPS = {
  staging: [
    'Apply the body above to the STAGING project only (dashboard: Authentication, Sign In / Providers, Phone; or PATCH /v1/projects/<staging ref>/config/auth).',
    'Set the real values of FITLOG_STAGING_TEST_OTP yourself: this output shows them masked.',
    'The test numbers stop working on sms_test_otp_valid_until. Re-run with a later --expires only if the launch date moves.',
    'Paste supabase/templates/confirmation.html and magic_link.html into the matching email templates so email codes arrive.',
    'Keep the placeholder SMS provider: it is not a real account and no SMS is delivered. A request for a number that is not a test number is sent to the provider API, which rejects it. G13 replaces it with the approved provider.',
  ],
  production: [
    'Production carries no test numbers, no test OTP and no expiry for one. Phone sign-in stays off until real SMS is approved (OW-5, G13).',
    'Never run `supabase config push` with supabase/config.toml against production: it would carry the local test numbers with it.',
    'Paste supabase/templates/confirmation.html and magic_link.html into the matching email templates so email codes arrive.',
  ],
};

/** The text the command prints. It says nothing was sent, masks every number and prints no code. */
export function renderDryRun(environment, settings) {
  return [
    `G13.test hosted auth settings for ${environment.toUpperCase()}. Dry run: nothing was sent, no hosted project was called.`,
    '',
    JSON.stringify(redact(settings), null, 2),
    '',
    ...(environment === 'production' ? ['This body holds no test numbers or test codes.', ''] : []),
    ...STEPS[environment].map((step, index) => `${index + 1}. ${step}`),
    '',
  ].join('\n');
}

const readRepo = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');
function templatesFromRepo() {
  return {
    mailer_subjects_confirmation: 'Your FitLog code · आपका FitLog कोड',
    mailer_subjects_magic_link: 'Your FitLog code · आपका FitLog कोड',
    mailer_templates_confirmation_content: readRepo('supabase/templates/confirmation.html'),
    mailer_templates_magic_link_content: readRepo('supabase/templates/magic_link.html'),
  };
}

/** The command line. Returns the exit code: 0 printed, 1 refused, 2 usage. */
export function run(
  argv,
  io = { stdout: process.stdout, stderr: process.stderr, env: process.env },
  now = new Date(),
) {
  const [environment, ...flags] = argv;
  const flag = (name) => flags[flags.indexOf(name) + 1];
  if (!['staging', 'production'].includes(environment) || !flags.includes('--dry-run')) {
    io.stderr.write(
      'usage: node scripts/backend/hosted-auth.mjs staging|production [--expires YYYY-MM-DD] --dry-run\nThere is no live mode: --dry-run is required, and nothing is ever sent.\n',
    );
    return 2;
  }
  try {
    const localConfig = readRepo('supabase/config.toml');
    const settings = hostedAuthSettings(environment, {
      otps: parseStagingOtps(io.env?.[ENV_NAME]),
      expires: flags.includes('--expires') ? flag('--expires') : undefined,
      now,
      localConfig,
      templates: templatesFromRepo(),
    });
    if (environment === 'production') {
      const problems = productionSettingsProblems(settings, localConfig);
      if (problems.length) throw new Error(`production settings refused: ${problems.join('; ')}`);
    }
    io.stdout.write(renderDryRun(environment, settings));
    return 0;
  } catch (error) {
    io.stderr.write(`${String(error.message)}\n`);
    return 1;
  }
}

if (invokedDirectly(import.meta.url)) process.exitCode = run(process.argv.slice(2));
