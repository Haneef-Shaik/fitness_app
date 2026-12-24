// Which Edge Functions run without the gateway's token check, read from supabase/config.toml line by line. It fails closed:
// TOML lets a table header be indented or spaced, and a key be quoted, dotted or written inline, so any line that names
// verify_jwt and is not a plain `verify_jwt = true` is reported, with the table it sits under.

const HEADER = /^\[{1,2}\s*([^[\]]*?)\s*\]{1,2}\s*(?:#.*)?$/;
const PLAIN = /^verify_jwt\s*=\s*(true|false)\s*(?:#.*)?$/;

/** One entry per setting that is not `true`: the table of a plain `false`, or the table and the line for any other form. */
export function gatewayChecksOff(config) {
  const off = [];
  let table = '';
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#')) continue;
    const header = HEADER.exec(line);
    if (header) table = header[1];
    else if (line.includes('verify_jwt')) {
      const value = PLAIN.exec(line)?.[1];
      if (value !== 'true') off.push(value ? table : `${table}: ${line}`);
    }
  }
  return off;
}
