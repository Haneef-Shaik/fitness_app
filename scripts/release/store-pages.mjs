import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The public pages Google Play asks for (web/store: the privacy policy and how to delete an account), with the contact address and
// the date filled in. The address is given on the command line and is never committed to main, because the repository is public;
// it becomes public only on the pages themselves. This script writes files and publishes nothing.
//   node scripts/release/store-pages.mjs --contact <email> --date 2026-12-28 --out <empty dir>

const SOURCE = fileURLToPath(new URL('../../web/store', import.meta.url));
export const PAGES = ['index.html', 'privacy/index.html', 'delete-account/index.html'];
const EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** A page with its blanks filled; throws rather than leave one open. */
export function fillPage(text, { contact, date }) {
  if (!EMAIL.test(contact ?? '')) throw new Error('--contact must be an email address');
  const at = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? new Date(`${date}T00:00:00Z`) : null;
  if (!at || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== date)
    throw new Error('--date must be a real date, as YYYY-MM-DD');
  const words = at.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const filled = text
    .replaceAll('__CONTACT_EMAIL__', contact)
    .replaceAll('__EFFECTIVE_DATE__', words);
  if (/__[A-Z_]+__/.test(filled)) throw new Error('a blank in the page has no value');
  return filled;
}

export function buildPages({ contact, date, out }) {
  if (!out) throw new Error('--out must name a folder');
  const target = resolve(out);
  if (existsSync(target) && readdirSync(target).length)
    throw new Error(`${target} is not empty; refusing to overwrite it`);
  // Every page is filled before any is written, so a wrong value leaves no half-made site behind.
  const pages = PAGES.map((page) => [
    page,
    fillPage(readFileSync(join(SOURCE, page), 'utf8'), { contact, date }),
  ]);
  for (const [page, text] of pages) {
    mkdirSync(join(target, page, '..'), { recursive: true });
    writeFileSync(join(target, page), text);
  }
  cpSync(join(SOURCE, 'style.css'), join(target, 'style.css'));
  writeFileSync(join(target, '.nojekyll'), '');
  return target;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = (flag) =>
    process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined;
  try {
    const made = buildPages({ contact: at('--contact'), date: at('--date'), out: at('--out') });
    process.stdout.write(`store pages written to ${made}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
