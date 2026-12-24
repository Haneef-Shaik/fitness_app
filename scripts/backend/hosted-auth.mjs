import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { phoneSignInProblems } from './auth-config.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';

// How the HOSTED projects' auth settings are set. This script has no live mode: it never calls a hosted Supabase project,
// reads no token and writes nothing. It builds the settings of one environment and prints the request body (Supabase
// Management API, PATCH /v1/projects/<ref>/config/auth) and the steps, for the owner to apply from the dashboard or with
// their own token. Check each field name against the API reference when you apply it; this build could not call it.
//   node scripts/backend/hosted-auth.mjs staging --dry-run
//   node scripts/backend/hosted-auth.mjs production --dry-run
// No environment offers sign-in by mobile number (owner, 21 Dec 2026, OD23-PH): the phone provider is off everywhere.

/** The settings of both environments: email carries a code as well as the link (the templates), at the repo's limits. */
const common = (templates) => ({
  external_email_enabled: true,
  external_phone_enabled: false,
  // On, Auth would mark a number added to an account as verified with no code (gym linking trusts that mark).
  sms_autoconfirm: false,
  mailer_autoconfirm: false,
  password_min_length: 12,
  // QA-12: eight digits and half an hour, as in supabase/config.toml.
  mailer_otp_length: 8,
  mailer_otp_exp: 1800,
  mailer_secure_email_change_enabled: true,
  ...(templates ?? {}),
});

/** The auth settings of one hosted environment as the Management API names them. Pure: `templates` comes from the caller. */
export function hostedAuthSettings(environment, { templates } = {}) {
  if (environment !== 'staging' && environment !== 'production')
    throw new Error(`unknown environment ${environment}; use staging or production`);
  return common(templates);
}

const TEMPLATES_STEP =
  'Paste supabase/templates/confirmation.html and magic_link.html into the matching email templates so email codes arrive.';
const PHONE_STEP =
  'Keep the Phone provider off, and delete any test numbers left under it from before (dashboard: Authentication, Sign In / Providers, Phone).';
const STEPS = {
  staging: ['Apply the body above to the STAGING project only.', PHONE_STEP, TEMPLATES_STEP],
  production: [
    'Never run `supabase config push` with supabase/config.toml against production: it holds local URLs and limits.',
    PHONE_STEP,
    TEMPLATES_STEP,
  ],
};

/** The text the command prints. It says nothing was sent. */
export function renderDryRun(environment, settings) {
  return [
    `Hosted auth settings for ${environment.toUpperCase()}. Dry run: nothing was sent, no hosted project was called.`,
    '',
    JSON.stringify(settings, null, 2),
    '',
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
export function run(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  const [environment, ...flags] = argv;
  if (!['staging', 'production'].includes(environment) || !flags.includes('--dry-run')) {
    io.stderr.write(
      'usage: node scripts/backend/hosted-auth.mjs staging|production --dry-run\nThere is no live mode: --dry-run is required, and nothing is ever sent.\n',
    );
    return 2;
  }
  try {
    const settings = hostedAuthSettings(environment, { templates: templatesFromRepo() });
    const problems = phoneSignInProblems(settings);
    if (problems.length) throw new Error(`${environment} settings refused: ${problems.join('; ')}`);
    io.stdout.write(renderDryRun(environment, settings));
    return 0;
  } catch (error) {
    io.stderr.write(`${String(error.message)}\n`);
    return 1;
  }
}

if (invokedDirectly(import.meta.url)) process.exitCode = run(process.argv.slice(2));
