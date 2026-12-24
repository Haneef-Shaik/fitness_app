// Mobile-number sign-in is off (owner, 21 Dec 2026, OD23-PH). Pure rules that keep it off in supabase/config.toml and in the
// hosted auth settings. Nothing here reads a file, reaches the network or prints a value: a problem line names the rule.

const KEY = /^\s*(?:"([^"]*)"|'([^']*)'|([A-Za-z0-9_.-]+))\s*=\s*(.*)$/;
const TABLE = /^\s*\[([^\][]+)\]\s*(?:#.*)?$/;

function scalar(raw) {
  const text = raw.trim();
  if (text.startsWith('"') || text.startsWith("'")) {
    const close = text.indexOf(text[0], 1);
    return close < 0 ? text.slice(1) : text.slice(1, close);
  }
  return text.replace(/\s+#.*$/, '').trim();
}

/** The tables of a TOML document as `{ 'a.b': { key: 'value' } }`; the root is `''`. Arrays and array tables are skipped. */
export function parseToml(text) {
  const doc = { '': {} };
  let table = '';
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[\[/.test(line)) {
      table = '\u0000skip';
      doc[table] ??= {};
      continue;
    }
    const header = TABLE.exec(line);
    if (header) {
      table = header[1].trim();
      doc[table] ??= {};
      continue;
    }
    const pair = KEY.exec(line);
    if (pair && !line.trimStart().startsWith('#'))
      doc[table][pair[1] ?? pair[2] ?? pair[3]] = scalar(pair[4]);
  }
  delete doc['\u0000skip'];
  return doc;
}

const PROVIDER = /^auth\.sms\.(?!test_otp$)[\w-]+$/;
/** A `[remotes.x]` table or `remotes.x` key, quoted or spaced or not: it changes the settings of a hosted project. */
const REMOTES = /^\s*(?:\[+\s*)?["']?remotes\b/m;

/**
 * The reader below understands only plain `[table]` headers and `key = value` lines. An SMS or hook setting written any other
 * way (dotted, quoted, spaced or inline) would slip past it, so it is refused rather than read.
 */
function unreadableAuth(text) {
  let table = '';
  for (const line of text.split(/\r?\n/)) {
    const header = TABLE.exec(line);
    if (header) {
      table = header[1].trim();
      if (/auth/.test(table) && /["'\s]/.test(table)) return true;
      continue;
    }
    const pair = /^\s*([^#=[\]][^=]*)=\s*(.*)$/.exec(line);
    if (!pair) continue;
    const [key, value] = [pair[1].trim(), pair[2]];
    if (table === '' && /^["']?auth\b/.test(key)) return true;
    if (table === 'auth' && /^["']?(sms|hook)\b/.test(key)) return true;
    if (/^auth\.(sms|hook)\b/.test(table) && (/[."']/.test(key) || value.startsWith('{')))
      return true;
  }
  return false;
}

/** Every way a config.toml text would let someone sign in by mobile number, or send an SMS. Empty when it is off. */
export function localConfigProblems(text) {
  const doc = parseToml(text);
  const problems = [];
  // Any `test_otp` at all, in any form (a table, an inline table, a dotted key): Auth accepts a fixed code for those numbers.
  if (text.split(/\r?\n/).some((line) => /test_otp/i.test(line.replace(/#.*$/, ''))))
    problems.push('a fixed test number is set (test_otp); there is no phone sign-in to test');
  if (doc['auth.sms']?.enable_signup !== 'false')
    problems.push('[auth.sms] enable_signup must be false: there is no sign-in by mobile number');
  if (doc['auth.sms']?.enable_confirmations !== 'true')
    problems.push(
      '[auth.sms] enable_confirmations must be true: off, a phone added to an account counts as verified with no code',
    );
  for (const [name, pairs] of Object.entries(doc)) {
    if (PROVIDER.test(name) && pairs.enabled === 'true')
      problems.push(`[${name}] enables an SMS provider`);
    if (name === 'auth.hook.send_sms' && pairs.enabled === 'true')
      problems.push(`[${name}] enables the send_sms hook`);
  }
  if (REMOTES.test(text))
    problems.push(
      'a [remotes.*] block changes a hosted project; use scripts/backend/hosted-auth.mjs',
    );
  if (unreadableAuth(text))
    problems.push(
      'an auth SMS or hook setting is written in a form this check cannot read; use a plain table and key',
    );
  return problems;
}

/** Problems for a hosted project's auth settings (Management API field names): the phone provider must be off. */
export function phoneSignInProblems(settings) {
  const problems = [];
  if (settings.external_phone_enabled !== false)
    problems.push('phone sign-in must be off (external_phone_enabled: false)');
  if (settings.sms_autoconfirm !== false)
    problems.push('sms_autoconfirm must be false: no number counts as verified without a code');
  for (const [key, value] of Object.entries(settings))
    if (/test_otp/i.test(key) && value !== '' && value !== null && value !== undefined)
      problems.push(`${key} is set: no project holds a test number or test code`);
  return problems;
}

/** QA-12: the email code must be long and short-lived enough (PRD 5.1). */
export function emailCodeProblems(text) {
  const email = parseToml(text)['auth.email'] ?? {};
  const problems = [];
  if (!(Number(email.otp_length) >= 8))
    problems.push('[auth.email] otp_length must be at least 8 (QA-12)');
  if (!(Number(email.otp_expiry) <= 1800))
    problems.push(
      '[auth.email] otp_expiry must be at most 1800 (PRD 5.1: a reset link lives 30 minutes)',
    );
  return problems;
}
