import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The Google services Code.gs uses, in memory, so its real source runs under Node for the tests. Like a real Sheet, a cell
// drops one leading apostrophe and would run text that starts with "=" as a formula (kept here as { formula }).
const SOURCE = new URL('./apps-script/Code.gs', import.meta.url);

const typed = (value) => {
  if (typeof value !== 'string') return value;
  if (value.startsWith("'")) return value.slice(1);
  return /^[=+]/.test(value) ? { formula: value } : value;
};

export function loadScript({ fetch = () => ({ code: 200, body: {} }), now = Date.now } = {}) {
  const props = {};
  const sheets = {};
  const files = {};
  const triggers = [];
  const fetched = [];
  const sheet = () => {
    const rows = [];
    return {
      rows,
      appendRow: (values) => rows.push(values.map(typed)),
      setFrozenRows() {},
      getDataRange: () => ({ getValues: () => rows.map((row) => [...row]) }),
      getRange: (r, c) => ({
        setValue: (value) => {
          rows[r - 1][c - 1] = typed(value);
        },
      }),
    };
  };
  const book = {
    getSheetByName: (name) => sheets[name] ?? null,
    insertSheet: (name) => (sheets[name] = sheet()),
  };
  const blob = (bytes, type) => ({ getBytes: () => bytes, getContentType: () => type });
  const addFile = (content) => {
    const id = `file_${randomUUID()}`;
    files[id] = content;
    return { getUrl: () => `https://drive.google.com/file/d/${id}/view` };
  };
  const trigger = (name) => {
    const chain = {
      timeBased: () => chain,
      everyMinutes: () => chain,
      forSpreadsheet: () => chain,
      onFormSubmit: () => chain,
      create: () => triggers.push({ getHandlerFunction: () => name }),
    };
    return chain;
  };
  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now()]));
    }
    static now = now;
  }
  const context = vm.createContext({
    Date: FakeDate,
    console: { error() {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name) => props[name] ?? null,
        setProperty: (name, value) => {
          props[name] = String(value);
        },
      }),
    },
    SpreadsheetApp: { getActive: () => book, flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ text, setMimeType: () => ({ text }) }),
    },
    Utilities: {
      getUuid: randomUUID,
      formatDate: (date, timeZone) =>
        new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(Number(date))),
      base64Decode: (text) => Buffer.from(text, 'base64'),
      base64Encode: (bytes) => Buffer.from(bytes).toString('base64'),
      newBlob: blob,
    },
    DriveApp: {
      createFolder: () => ({ getId: () => 'folder' }),
      getFolderById: () => ({ createFile: addFile }),
      getFileById: (id) => {
        if (!files[id]) throw new Error('no such file');
        return { getBlob: () => files[id] };
      },
    },
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: (old) => triggers.splice(triggers.indexOf(old), 1),
      newTrigger: trigger,
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        fetched.push({ url, options });
        const { code, body } = fetch(url, options);
        return { getResponseCode: () => code, getContentText: () => JSON.stringify(body) };
      },
    },
  });
  vm.runInContext(readFileSync(SOURCE, 'utf8'), context);
  const post = (body) =>
    JSON.parse(
      context.doPost({
        postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) },
      }).text,
    );
  const get = (parameter) => JSON.parse(context.doGet({ parameter }).text);
  const reports = () => {
    const [names, ...rows] = sheets.Reports.rows;
    return rows.map((row) => Object.fromEntries(names.map((name, i) => [name, row[i]])));
  };
  return { script: context, props, triggers, fetched, post, get, reports, addFile, blob };
}
