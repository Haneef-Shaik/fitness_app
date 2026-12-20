import { readFileSync } from 'node:fs';

// PL-2: read a few NAMED values from a git-ignored env file (.env.ops, apps/mobile/.env.staging, supabase/functions/.env)
// without sourcing it: sourcing would load every value in the file, including the production ones, into a shell. The values
// are returned to the caller and are never printed here. A name that is absent or empty is reported by name only.

/** `NAME=value` lines as an object; comments, blank lines and quotes are handled, and nothing is expanded. */
export function parseEnvText(text) {
  const values = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    values[match[1]] = value;
  }
  return values;
}

/** The named values from `file`; throws naming every missing or empty one (never a value). */
export function readNamed(file, names, read = (path) => readFileSync(path, 'utf8')) {
  const all = parseEnvText(read(file));
  const missing = names.filter((name) => !all[name]);
  if (missing.length) throw new Error(`${file} has no value for ${missing.join(', ')}`);
  return Object.fromEntries(names.map((name) => [name, all[name]]));
}
