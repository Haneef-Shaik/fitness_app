/**
 * FitLog problem reports: the hub of the bug loop (docs/operations/BUG-LOOP.md). It lives in the Google Sheet that holds the
 * tester form's responses and is deployed as a web app. It
 *   - stores a report from the app (doPost) or the Google Form (onFormSubmitted) as one row of the "Reports" tab, with its
 *     screenshot in a private Drive folder;
 *   - starts one Claude Code routine session per new report (dispatch, every 5 minutes), up to DAILY_LIMIT a day;
 *   - gives that session its report and takes its result back, for that one report's key only;
 *   - emails you that a report arrived or a session ended, by number only: the words stay in the Sheet;
 *   - marks reports released when the Play workflow says their fix is out;
 *   - clears a report's words and screenshot after KEEP_DAYS (tidy, every day), as the app promises the tester.
 *
 * The web address ships inside the app, so anyone who takes the app apart can post here. A report is therefore untrusted text:
 * it is never a formula, never an instruction, and the daily limits bound what a flood can cost.
 *
 * Script properties: AGENT_ON ("yes" starts sessions, anything else does not), WEBAPP_URL, ROUTINE_ID, ROUTINE_TOKEN,
 * DAILY_LIMIT (5 when absent). setup() makes RELEASE_KEY and FOLDER_ID.
 */

const TAB = 'Reports';
const COLUMNS = [
  'Received',
  'Ref',
  'Status',
  'Comment',
  'Screen',
  'Build',
  'Device',
  'Support reference',
  'Failure',
  'Screenshot',
  'Session',
  'Pull request',
  'Released in',
  'Note',
  'Started',
  'Source',
  'Report id',
  'Key',
];
const PULL_REQUEST = /^https:\/\/github\.com\/Haneef-Shaik\/fitness_app\/pull\/\d+$/;
const FIRE = 'https://api.anthropic.com/v1/claude_code/routines/';
const MAX_BODY = 6 * 1024 * 1024;
const MAX_PICTURE = 5 * 1024 * 1024;
/** Counted apart, so a flood of posts cannot shut out the form. */
const MAX_A_DAY = { app: 200, form: 100 };
/** Base64 characters of app screenshots a day: later reports are kept without theirs. */
const MAX_PICTURES_A_DAY = 100 * 1024 * 1024;
/** Emails a day of each kind, so that a flood of reports cannot shut out the results. The Sheet has the rest. */
const MAX_MAILS_A_DAY = 20;
const KEEP_DAYS = 90;
const STUCK_MS = 10 * 60000;
/** Google Forms puts each upload in a folder it names this way. */
const FORM_FOLDER = /\(File responses\)$/;
const KEY_DAYS = 7;
const LOCK_MS = 20000;
/** What a session may say about its report, and the status the Sheet shows for it. */
const OUTCOMES = { pr: 'PR open', duplicate: 'duplicate', 'no-fix': 'needs you' };

const props_ = () => PropertiesService.getScriptProperties();
const tab_ = () => SpreadsheetApp.getActive().getSheetByName(TAB);
const text_ = (value, max) => (typeof value === 'string' ? value : '').slice(0, max);
/** Columns only this script writes, in forms a Sheet leaves alone. */
const OWN = ['Ref', 'Status', 'Key'];
/** Text a Sheet keeps as it is: without the apostrophe it runs "=1" as a formula and turns "1/2" into a date. */
const cell_ = (name, value) =>
  typeof value === 'string' && value && !OWN.includes(name) ? `'${value}` : value;
const json_ = (body) =>
  ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
const refuse_ = (error) => json_({ ok: false, error });
const day_ = (date) => Utilities.formatDate(date, 'Asia/Kolkata', 'yyyy-MM-dd');

function locked_(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(LOCK_MS);
  let result;
  try {
    result = work();
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Sending takes a second or two, so no other report waits for it.
  outbox_.splice(0).forEach(send_);
  return result;
}

/** Every report as { row, <column>: value }. */
function reports_() {
  const [, ...rows] = tab_().getDataRange().getValues();
  return rows.map((values, i) =>
    Object.assign({ row: i + 2 }, ...COLUMNS.map((name, c) => ({ [name]: values[c] }))),
  );
}

function set_(row, changes) {
  for (const [name, value] of Object.entries(changes))
    tab_()
      .getRange(row, COLUMNS.indexOf(name) + 1)
      .setValue(cell_(name, value));
}

/** Run once from the editor, and again after a change to this file: safe to repeat. */
function setup() {
  const book = SpreadsheetApp.getActive();
  if (!tab_()) {
    const sheet = book.insertSheet(TAB);
    sheet.appendRow(COLUMNS);
    sheet.setFrozenRows(1);
  }
  const props = props_();
  if (!props.getProperty('RELEASE_KEY'))
    props.setProperty('RELEASE_KEY', Utilities.getUuid() + Utilities.getUuid());
  if (!props.getProperty('FOLDER_ID'))
    props.setProperty('FOLDER_ID', DriveApp.createFolder('FitLog report screenshots').getId());
  if (!props.getProperty('AGENT_ON')) props.setProperty('AGENT_ON', 'no');
  const wanted = ['dispatch', 'onFormSubmitted', 'tidy'];
  ScriptApp.getProjectTriggers()
    .filter((trigger) => wanted.includes(trigger.getHandlerFunction()))
    .forEach((trigger) => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('dispatch').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('tidy').timeBased().everyDays(1).create();
  ScriptApp.newTrigger('onFormSubmitted').forSpreadsheet(book).onFormSubmit().create();
}

/** Adds to today's total under this name; false, adding nothing, once that would pass the limit. */
function admit_(name, amount, limit) {
  const today = day_(new Date());
  const [day, total] = (props_().getProperty(name) || '').split('|');
  const next = (day === today ? Number(total) : 0) + amount;
  if (next > limit) return false;
  props_().setProperty(name, `${today}|${next}`);
  return true;
}

/** Emails that go once the lock is free. A run of the script starts with none. */
const outbox_ = [];

/**
 * Emails the owner, from inside locked_. Never what a tester wrote or showed: the app promises that is cleared after
 * KEEP_DAYS, and an email is not.
 */
function tell_(kind, subject, line) {
  if (admit_(`MAILS_${kind}`, 1, MAX_MAILS_A_DAY)) outbox_.push({ subject, line });
}

/** A failure is only logged, because the report itself is safe in the Sheet. */
function send_({ subject, line }) {
  try {
    MailApp.sendEmail(
      Session.getEffectiveUser().getEmail(),
      `FitLog: ${subject}`,
      `${line}\n\nOpen the Reports tab: ${SpreadsheetApp.getActive().getUrl()}`,
    );
  } catch (error) {
    console.error(error);
  }
}

function store_(report) {
  const number = Number(props_().getProperty('LAST_REF') || 0) + 1;
  props_().setProperty('LAST_REF', String(number));
  const ref = `BUG-${String(number).padStart(4, '0')}`;
  const values = {
    Received: new Date(),
    Ref: ref,
    Status: 'new',
    Key: Utilities.getUuid(),
    ...report,
    Screenshot: report.picture ? save_(ref, report.picture) : report.Screenshot || '',
  };
  tab_().appendRow(
    COLUMNS.map((name) => cell_(name, values[name] === undefined ? '' : values[name])),
  );
  tell_('NEW', `new problem report ${ref}`, 'A tester sent a report.');
  return ref;
}

function save_(ref, base64) {
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), 'image/jpeg', `${ref}.jpg`);
  return DriveApp.getFolderById(props_().getProperty('FOLDER_ID')).createFile(blob).getUrl();
}

function doPost(e) {
  const raw = (e && e.postData && e.postData.contents) || '';
  if (raw.length > MAX_BODY) return refuse_('TOO_LARGE');
  let body;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    return refuse_('NOT_JSON');
  }
  if (!body || typeof body !== 'object') return refuse_('NOT_JSON');
  try {
    if (body.kind === 'status') return locked_(() => status_(body));
    if (body.kind === 'release') return locked_(() => release_(body));
    return locked_(() => receive_(body));
  } catch (error) {
    console.error(error);
    return refuse_('BUSY');
  }
}

/** A report from the app. The same id is stored once, however often a weak connection makes the app send it. */
function receive_(body) {
  const id = text_(body.id, 64);
  const comment = text_(body.comment, 2000).trim();
  if (body.v !== 1 || !/^[0-9a-f-]{36}$/i.test(id) || !comment) return refuse_('INVALID');
  const picture = typeof body.screenshot === 'string' ? body.screenshot : '';
  if (picture && (picture.length > MAX_PICTURE || !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(picture)))
    return refuse_('INVALID');
  if (reports_().some((report) => report['Report id'] === id)) return json_({ ok: true });
  if (!admit_('INTAKE_APP', 1, MAX_A_DAY.app)) return refuse_('FULL');
  const keepPicture = picture && admit_('PICTURES', picture.length, MAX_PICTURES_A_DAY);
  const device = body.device && typeof body.device === 'object' ? body.device : {};
  store_({
    Source: 'app',
    'Report id': id,
    Comment: comment,
    picture: keepPicture ? picture : '',
    Note:
      picture && !keepPicture ? "Sent with a screenshot; today's space for them was used up." : '',
    Screen: text_(body.screen, 200),
    'Support reference': text_(body.reference, 20),
    Failure: text_(body.failure, 1500),
    Build: [text_(device.appVersion, 20), text_(device.build, 40)].filter(Boolean).join(' '),
    Device: [
      `${text_(device.platform, 20)} ${text_(device.osVersion, 20)}`.trim(),
      text_(device.window, 20),
      `text ${Number(device.fontScale) || 1}x`,
      text_(device.locale, 10),
      text_(device.scheme, 10),
    ]
      .filter(Boolean)
      .join(', '),
  });
  return json_({ ok: true });
}

/** A response to the Google Form: every answer but an email address, and a link to the first file. */
function onFormSubmitted(e) {
  const answers = Object.entries((e && e.namedValues) || {})
    .map(([question, values]) => [question, values.join(', ').trim()])
    .filter(([question, answer]) => answer && !/e-?mail|timestamp/i.test(question));
  if (!answers.length) return;
  const isFile = (answer) => /^https:\/\/drive\.google\.com\//.test(answer);
  const file = answers.find(([, answer]) => isFile(answer));
  locked_(() => {
    // The answer is still in the form's own tab.
    if (!admit_('INTAKE_FORM', 1, MAX_A_DAY.form))
      return console.warn('Form answer not queued: full');
    store_({
      Source: 'form',
      'Report id': Utilities.getUuid(),
      Comment: answers
        .filter(([, answer]) => !isFile(answer))
        .map(([question, answer]) => `${question}: ${answer}`)
        .join('\n')
        .slice(0, 4000),
      Screenshot: file ? file[1].split(', ')[0] : '',
    });
  });
}

/** Starts a session for the oldest new report. Runs every 5 minutes. */
function dispatch() {
  const props = props_();
  if (props.getProperty('AGENT_ON') !== 'yes') return;
  const report = locked_(() => {
    const all = reports_();
    all
      .filter(
        ({ Status, Started }) =>
          Status === 'starting' && Date.now() - new Date(Started).getTime() > STUCK_MS,
      )
      .forEach(({ row }) => set_(row, unsure_('The script stopped while starting the session.')));
    const today = day_(new Date());
    const started = all.filter(
      ({ Started }) => Started && day_(new Date(Started)) === today,
    ).length;
    const limit = Number(props.getProperty('DAILY_LIMIT') || 5);
    if (started >= (Number.isInteger(limit) ? limit : 5)) return null;
    const next = all.find(({ Status }) => Status === 'new');
    // Marked first: the routine has no way to refuse a repeat, so a call whose answer is lost must not be made again.
    if (next) set_(next.row, { Status: 'starting', Started: new Date(), Note: '' });
    return next || null;
  });
  if (!report) return;
  const outcome = fire_(props, report);
  locked_(() => {
    const row = reports_().find(({ Ref }) => Ref === report.Ref);
    if (row) set_(row.row, outcome);
  });
}

/** A session may or may not have started, so only a person can say whether to try again. */
const unsure_ = (what) => ({
  Status: 'check',
  Note: `${what} If claude.ai/code shows no session for it, set Status to new.`,
});

function fire_(props, report) {
  let response;
  try {
    response = UrlFetchApp.fetch(`${FIRE}${props.getProperty('ROUTINE_ID')}/fire`, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: `Bearer ${props.getProperty('ROUTINE_TOKEN')}`,
        'anthropic-version': '2026-10-21',
      },
      payload: JSON.stringify({ text: brief_(props, report) }),
      muteHttpExceptions: true,
    });
  } catch (error) {
    return unsure_('Claude did not answer.');
  }
  const code = response.getResponseCode();
  if (code === 200) {
    let session = '';
    try {
      session = text_(JSON.parse(response.getContentText()).claude_code_session_url, 300);
    } catch (error) {
      console.error(error);
    }
    return { Status: 'fixing', Session: session };
  }
  if (code === 429) return { Status: 'new', Started: '', Note: 'Claude was busy; trying again.' };
  if (code >= 500) return unsure_(`Claude answered ${code}.`);
  // A wrong id or an expired token fails every report the same way, so stop until it is put right.
  props.setProperty('AGENT_ON', 'no');
  return {
    Status: 'new',
    Started: '',
    Note: `Claude refused (${code}): check ROUTINE_ID and ROUTINE_TOKEN, then set AGENT_ON to yes.`,
  };
}

/** Only what the session needs to fetch the report itself; no word of the tester's is here. */
function brief_(props, { Ref, Key }) {
  return JSON.stringify({ ref: Ref, key: Key, url: props.getProperty('WEBAPP_URL') });
}

/** The report a key opens, for KEY_DAYS after its session started. */
function opened_(ref, key) {
  const report = reports_().find(({ Ref }) => Ref === ref);
  if (!report || !key || report.Key !== key || !report.Started) return null;
  return Date.now() - new Date(report.Started).getTime() < KEY_DAYS * 86400000 ? report : null;
}

/** ?ref=BUG-0001&key=…: that report as JSON, with its screenshot in base64. */
function doGet(e) {
  const { ref, key } = (e && e.parameter) || {};
  const report = opened_(ref, key);
  if (!report) return refuse_('NOT_FOUND');
  return json_({
    ok: true,
    ref,
    received: report.Received,
    comment: report.Comment,
    screen: report.Screen,
    build: report.Build,
    device: report.Device,
    supportReference: report['Support reference'],
    failure: report.Failure,
    screenshot: picture_(report.Screenshot),
  });
}

/** Only a file the app or the form put in Drive: a form answer is free text, and may name any other file of the owner's. */
function ours_(file) {
  const folders = file.getParents();
  while (folders.hasNext()) {
    const folder = folders.next();
    if (folder.getId() === props_().getProperty('FOLDER_ID') || FORM_FOLDER.test(folder.getName()))
      return true;
  }
  return false;
}

function picture_(url) {
  const id = (/[-\w]{25,}/.exec(url || '') || [])[0];
  if (!id) return null;
  try {
    const file = DriveApp.getFileById(id);
    if (!ours_(file)) return null;
    const blob = file.getBlob();
    if (!/^image\/(jpeg|png|webp)$/.test(blob.getContentType())) return null;
    const bytes = blob.getBytes();
    return bytes.length > MAX_PICTURE
      ? null
      : { type: blob.getContentType(), base64: Utilities.base64Encode(bytes) };
  } catch (error) {
    return null;
  }
}

/** The session's result: { kind: "status", ref, key, outcome: "pr" | "duplicate" | "no-fix", pr?, note? }. */
function status_(body) {
  const report = opened_(body.ref, body.key);
  if (!report) return refuse_('NOT_FOUND');
  const status = Object.prototype.hasOwnProperty.call(OUTCOMES, body.outcome)
    ? OUTCOMES[body.outcome]
    : null;
  const pr = text_(body.pr, 200);
  if (!status || (pr && !PULL_REQUEST.test(pr)) || (body.outcome === 'pr' && !pr))
    return refuse_('INVALID');
  if (String(report.Status) === 'released') return refuse_('RELEASED');
  set_(report.row, { Status: status, 'Pull request': pr, Note: text_(body.note, 1000) });
  tell_(
    'RESULT',
    `${report.Ref} is now "${status}"`,
    body.outcome === 'pr' ? `Review and merge: ${pr}` : 'The note says why.',
  );
  return json_({ ok: true });
}

/** The Play workflow's result: { kind: "release", key, build, refs, draft }. */
function release_(body) {
  const key = props_().getProperty('RELEASE_KEY');
  if (!key || body.key !== key || !Array.isArray(body.refs)) return refuse_('NOT_FOUND');
  const build = text_(String(body.build), 20);
  const draft = body.draft === true;
  // A build that is out also holds the fixes of every draft before it.
  const released = reports_().filter(
    ({ Ref, Status }) =>
      Status !== 'released' && (body.refs.includes(Ref) || (!draft && Status === 'uploaded')),
  );
  released.forEach(({ row }) =>
    set_(
      row,
      draft
        ? {
            Status: 'uploaded',
            'Released in': build,
            Note: 'Uploaded to Play as a draft: roll it out in Play Console, then set Status to released.',
          }
        : { Status: 'released', 'Released in': build, Note: '' },
    ),
  );
  return json_({ ok: true, released: released.map(({ Ref }) => Ref) });
}

/** Clears what a tester said and showed once it is KEEP_DAYS old. The row stays, so its number still means something. */
function tidy() {
  const before = Date.now() - KEEP_DAYS * 86400000;
  locked_(() => {
    reports_()
      .filter(({ Received, Key }) => Key && new Date(Received).getTime() < before)
      .forEach((report) => {
        trash_(report.Screenshot);
        set_(report.row, {
          Comment: '',
          Failure: '',
          Device: '',
          Screenshot: '',
          Note: '',
          Key: '',
          Status: report.Status === 'new' ? 'expired' : report.Status,
        });
      });
  });
}

function trash_(url) {
  const id = (/[-\w]{25,}/.exec(url || '') || [])[0];
  if (!id) return;
  try {
    const file = DriveApp.getFileById(id);
    if (ours_(file)) file.setTrashed(true);
  } catch (error) {
    console.error(error);
  }
}
