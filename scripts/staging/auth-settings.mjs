import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertStagingTarget, scrubber } from './deploy.mjs';
import { readNamed } from './env-file.mjs';

// PL-2 scope: the STAGING project's auth settings (redirect URLs, password rule, email templates), set through the Supabase
// Management API (PATCH /v1/projects/<ref>/config/auth), never with `supabase config push` (that would carry config.toml's
// public local test numbers and code to a hosted project). Only the keys below are ever sent: no phone, test-number, SMS,
// SMTP or provider key can be in the body (G13.test and OW-3.later own those). The current settings are read first and the
// changed key NAMES are printed; template bodies and values of other keys are not.
// The email templates are set only with --with-templates, which needs a custom SMTP sender (see stagingAuthSettings).
//   node scripts/staging/auth-settings.mjs [--dry-run] [--with-templates] [--env-file <.env.ops>]

export const SITE_URL = 'fitlog://auth/callback';
export const REDIRECT_URLS = ['fitlog://auth/callback', 'fitlog:///auth/callback'];
/** Keys the body may never carry, whoever asks. */
export const FORBIDDEN_KEY =
  /(^|_)(sms|smtp|test_otp|secret|password_hash)|^external_(?!anonymous_users_enabled$)|twilio|auth_token/i;
const SUBJECT = 'Your FitLog code · आपका FitLog कोड';

const tomlNumber = (config, section, key) => {
  const start = config.indexOf(`[${section}]`);
  if (start < 0) throw new Error(`config.toml has no [${section}] table`);
  const rest = config.slice(start + section.length + 2);
  const table = rest.slice(0, rest.search(/^\[/m) < 0 ? undefined : rest.search(/^\[/m));
  const value = new RegExp(`^\\s*${key}\\s*=\\s*(\\d+)`, 'm').exec(table)?.[1];
  if (!value) throw new Error(`config.toml [${section}] has no ${key}`);
  return Number(value);
};

/**
 * The settings body for staging. Pure: the templates and config.toml text come from the caller. The email templates are in the
 * body only with `withTemplates`: Supabase refuses to change them on a free-plan project that uses its built-in email sender
 * (400 "Email template modification is not available for free tier projects using the default email provider", seen on the
 * staging project on 20 Dec 2026), so they wait for a custom SMTP sender (OW-3.later, PL-3) and are not sent before.
 */
export function stagingAuthSettings({ templates, config, withTemplates = false }) {
  if (withTemplates) {
    for (const name of ['confirmation', 'magic_link']) {
      if (!String(templates?.[name] ?? '').includes('{{ .Token }}')) {
        throw new Error(
          `the ${name} template must carry the code ({{ .Token }}), so email works by code as well as by link`,
        );
      }
    }
  }
  return {
    site_url: SITE_URL,
    uri_allow_list: REDIRECT_URLS.join(','),
    password_min_length: tomlNumber(config, 'auth', 'minimum_password_length'),
    mailer_otp_length: tomlNumber(config, 'auth.email', 'otp_length'),
    mailer_otp_exp: tomlNumber(config, 'auth.email', 'otp_expiry'),
    mailer_autoconfirm: false,
    mailer_secure_email_change_enabled: true,
    external_anonymous_users_enabled: false,
    refresh_token_rotation_enabled: true,
    security_refresh_token_reuse_interval: 10,
    ...(withTemplates
      ? {
          mailer_subjects_confirmation: SUBJECT,
          mailer_subjects_magic_link: SUBJECT,
          mailer_templates_confirmation_content: templates.confirmation,
          mailer_templates_magic_link_content: templates.magic_link,
        }
      : {}),
  };
}

/** The keys whose value in `body` differs from `current`, sorted. */
export function changedKeys(current, body) {
  return Object.keys(body)
    .filter((key) => JSON.stringify(current?.[key]) !== JSON.stringify(body[key]))
    .sort();
}

/** Applies `body` to the staging project. `api(path, init)` is injected. Returns { changed }. */
export async function applySettings({
  env,
  body,
  api,
  write = (text) => process.stdout.write(text),
  dryRun = false,
}) {
  const forbidden = Object.keys(body).filter((key) => FORBIDDEN_KEY.test(key));
  if (forbidden.length)
    throw new Error(`auth settings refused: ${forbidden.join(', ')} may not be set here`);
  const call =
    api ??
    ((path, init) =>
      fetch(`https://api.supabase.com${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`,
          'content-type': 'application/json',
        },
      }));
  const ref = await assertStagingTarget({ env, api: (path) => call(path) });
  const path = `/v1/projects/${ref}/config/auth`;
  const read = await call(path);
  if (!read.ok)
    throw new Error(`reading the staging auth settings failed with status ${read.status}`);
  const current = await read.json();
  // Read only: no phone key is ever sent from here. A project someone switched on by hand fails the run (OD23-PH).
  const on = ['external_phone_enabled', 'sms_autoconfirm'].filter((key) => current?.[key] === true);
  if (on.length)
    throw new Error(
      `mobile-number sign-in is off by decision, but staging has ${on.join(' and ')} on; turn it off in the dashboard`,
    );
  const changed = changedKeys(current, body);
  write(
    `staging auth settings: ${changed.length ? `will change ${changed.join(', ')}` : 'already as reviewed'}\n`,
  );
  if (dryRun || !changed.length) return { changed };
  const patch = await call(path, { method: 'PATCH', body: JSON.stringify(body) });
  if (!patch.ok)
    throw new Error(`setting the staging auth settings failed with status ${patch.status}`);
  write('staging auth settings: applied\n');
  return { changed };
}

const NAMES = [
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_STAGING_PROJECT_REF',
  'SUPABASE_STAGING_DB_PASSWORD',
];

export async function main(
  argv,
  { root = fileURLToPath(new URL('../../', import.meta.url)), env = process.env } = {},
) {
  const at = argv.indexOf('--env-file');
  const merged = at >= 0 ? { ...env, ...readNamed(argv[at + 1], NAMES) } : env;
  try {
    const read = (path) => readFileSync(join(root, path), 'utf8');
    const body = stagingAuthSettings({
      templates: {
        confirmation: read('supabase/templates/confirmation.html'),
        magic_link: read('supabase/templates/magic_link.html'),
      },
      config: read('supabase/config.toml'),
      withTemplates: argv.includes('--with-templates'),
    });
    await applySettings({ env: merged, body, dryRun: argv.includes('--dry-run') });
    return 0;
  } catch (error) {
    process.stderr.write(`${scrubber(merged)(error.message)}\n`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).then((code) => (process.exitCode = code));
