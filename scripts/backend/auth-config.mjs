// G13.test (D24, 16 Dec 2026): pure rules for the auth settings that hold the fixed test numbers and codes. They live only
// in supabase/config.toml, which is the LOCAL configuration; production must never carry one. Nothing here reads a file,
// reaches the network or prints a number or a code: a problem line names the file and the rule, never the value.

/** The only numbers config.toml may list as test numbers: a block nobody is expected to hold. Written without the plus sign. */
export const TEST_NUMBER_BLOCK = /^915550100\d{3}$/;
const SIX_DIGITS = /^\d{6}$/;
/** The placeholder SMS provider's account id: all zeros after the prefix. It is not a credential, and it must never reach production. */
const PLACEHOLDER_SID = /^AC0+$/;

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

const isTestOtpTable = (name) =>
  name === 'auth.sms.test_otp' || name.endsWith('.auth.sms.test_otp');

/** Every test number and code in a config document, in any table: `{ table, number, code }`. */
export function testOtps(text) {
  return Object.entries(parseToml(text)).flatMap(([table, pairs]) =>
    isTestOtpTable(table)
      ? Object.entries(pairs).map(([number, code]) => ({ table, number, code }))
      : [],
  );
}

/**
 * Fail closed: any `test_otp` text that is not one of the two plain table headers this reader understands (an inline table, a
 * dotted key, a quoted or spaced header) is a problem, because the reader would not see the numbers in it.
 */
function unreadableTestOtp(text) {
  const allowed = [/^\[auth\.sms\.test_otp\]$/, /^\[remotes\.[\w-]+\.auth\.sms\.test_otp\]$/];
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*#.*$/, '').trim())
    .filter(
      (line) =>
        /test_otp/i.test(line) &&
        !allowed.some((pattern) => pattern.test(line.replace(/\s+#.*$/, ''))),
    )
    .map(
      () =>
        'test_otp appears in a form this check cannot read (use the plain [auth.sms.test_otp] table)',
    );
}

const remoteTables = (doc) => Object.keys(doc).filter((name) => name.startsWith('remotes.'));
const placeholderEnabled = (doc) =>
  Object.entries(doc).some(
    ([name, pairs]) =>
      (name === 'auth.sms.twilio' || /^remotes\.[\w-]+\.auth\.sms\.twilio$/.test(name)) &&
      pairs.enabled === 'true' &&
      PLACEHOLDER_SID.test(pairs.account_sid ?? ''),
  );

/** What the LOCAL config.toml must satisfy: test numbers only in the reserved block, six-digit codes, phone sign-up on. */
export function localConfigProblems(text) {
  const doc = parseToml(text);
  const problems = [...unreadableTestOtp(text)];
  const entries = testOtps(text);
  if (!entries.some((entry) => entry.table === 'auth.sms.test_otp'))
    problems.push('config.toml lists no test numbers in [auth.sms.test_otp]');
  for (const { table, number, code } of entries) {
    if (!TEST_NUMBER_BLOCK.test(number))
      problems.push(`[${table}] lists ${number}, which is outside the reserved test block`);
    if (!SIX_DIGITS.test(code))
      problems.push(`[${table}] gives ${number} a code that is not six digits`);
  }
  if (remoteTables(doc).length)
    problems.push(
      'config.toml has a [remotes.*] block, which would inherit the base test numbers; build hosted settings with scripts/backend/hosted-auth.mjs instead',
    );
  const sms = doc['auth.sms'] ?? {};
  if (sms.enable_signup !== 'true')
    problems.push('[auth.sms] enable_signup must be true (phone sign-up, D24)');
  if (sms.enable_confirmations !== 'true')
    problems.push('[auth.sms] enable_confirmations must be true (a phone is confirmed by code)');
  if (sms.max_frequency !== '60s')
    problems.push('[auth.sms] max_frequency must be 60s (PRD 5.1 resend wait)');
  if (doc['auth.sms.twilio']?.enabled !== 'true')
    problems.push(
      '[auth.sms.twilio] enabled must be true: the placeholder provider is what lets phone sign-up turn on',
    );
  return problems;
}

/** What a config document must satisfy to reach production: no test number or code anywhere, no placeholder provider. */
export function productionConfigProblems(text) {
  const doc = parseToml(text);
  const problems = [...unreadableTestOtp(text)];
  for (const { table } of testOtps(text)) problems.push(`a test number is set in [${table}]`);
  const base = testOtps(text).some((entry) => entry.table === 'auth.sms.test_otp');
  for (const name of remoteTables(doc))
    if (base && !isTestOtpTable(name))
      problems.push(`a [${name}] block would inherit the base test numbers`);
  if (placeholderEnabled(doc))
    problems.push(
      'the placeholder SMS provider is enabled; production needs the approved provider (G13)',
    );
  return problems;
}

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A regular expression that finds a test number written any way (with or without the plus and the country code). */
const numberPattern = (number) =>
  new RegExp(`(?<!\\d)(?:91)?${escape(number.replace(/^91/, ''))}(?!\\d)`);
const codePattern = (code) => new RegExp(`(?<!\\d)${escape(code)}(?!\\d)`);

/** The local numbers and codes in a config text, as the patterns that find them. */
function patternsOf(configText) {
  const entries = testOtps(configText).filter((entry) => entry.table === 'auth.sms.test_otp');
  return {
    numbers: entries.map((entry) => numberPattern(entry.number)),
    codes: [...new Set(entries.map((entry) => entry.code))].map(codePattern),
  };
}

/** Problems for a hosted project's auth settings (Management API field names) that would go to production. */
export function productionSettingsProblems(settings, localConfigText) {
  const problems = [];
  for (const [key, value] of Object.entries(settings)) {
    if (/test_otp/i.test(key) && value !== '' && value !== null && value !== undefined)
      problems.push(`${key} is set: production holds no test number, test OTP or test OTP expiry`);
  }
  const { numbers, codes } = patternsOf(localConfigText);
  for (const [key, value] of Object.entries(settings)) {
    const text = String(value);
    if (numbers.some((pattern) => pattern.test(text)))
      problems.push(`${key} holds a local test number`);
    if (codes.some((pattern) => pattern.test(text)))
      problems.push(`${key} holds the local test code`);
  }
  if (
    settings.external_phone_enabled === true &&
    PLACEHOLDER_SID.test(String(settings.sms_twilio_account_sid ?? ''))
  )
    problems.push('phone sign-in is on with the placeholder SMS provider');
  return problems;
}

/**
 * The files outside the allow-list that hold a local test number or code, one line per file and kind. `files` maps a path to
 * its text; the numbers and the code come from `configText`. A line never repeats the value it found.
 */
export function leakProblems(files, configText, allow = ['supabase/config.toml']) {
  const { numbers, codes } = patternsOf(configText);
  const problems = [];
  for (const [path, text] of Object.entries(files)) {
    if (allow.includes(path)) continue;
    if (numbers.some((pattern) => pattern.test(text)))
      problems.push(`${path} holds a local test number`);
    if (codes.some((pattern) => pattern.test(text)))
      problems.push(`${path} holds the local test code`);
  }
  return problems;
}
