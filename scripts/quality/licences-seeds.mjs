// QA-15: seed SQL. A file that puts rows into the catalogue is listed with its sources and pinned by its hash, so new
// content cannot arrive unreviewed. A source recorded as excluded from release must not reach a migration or the app.
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { checkList, claimProblems, sortedUnique } from './licences-lib.mjs';

const CONTENT_INSERT =
  /\binsert\s+into\s+(?:public\.)?(?:exercises|foods|food_source_\w+|muscles|equipment|programmes)\b/i;
/** A migration's own statements: comments and function bodies, which run only when called, are left out. */
const topLevel = (sql) =>
  sql.replace(/--.*$/gm, '').replace(/\bas\s+(\$\w*\$)[\s\S]*?\1/gi, 'as $$body$$');

/** The files `supabase db reset` loads, from the [db.seed] table of config.toml. */
export function configuredSeeds(toml) {
  const table = /\[db\.seed\]([\s\S]*?)(?:\n\[|$)/.exec(toml.replace(/^\s*#.*$/gm, ''))?.[1] ?? '';
  const paths = /sql_paths\s*=\s*\[([^\]]*)\]/.exec(table)?.[1] ?? '';
  return [...paths.matchAll(/["']([^"']+)["']/g)].map(([, path]) => posix.join('supabase', path));
}

/**
 * `sql` and `app` are maps of repository path to text: the SQL under supabase/ and the app's own source. `config` is
 * config.toml's text.
 */
export function seedProblems({ sql, app, config, seedFiles, allowances }) {
  const migrations = Object.keys(sql).filter((file) => file.startsWith('supabase/migrations/'));
  const found = sortedUnique([
    ...Object.keys(sql).filter((file) => !migrations.includes(file)),
    ...migrations.filter((file) => CONTENT_INSERT.test(topLevel(sql[file]))),
    ...configuredSeeds(config),
  ]);
  const released = [...migrations.map((file) => [file, sql[file]]), ...Object.entries(app)];
  const listed = seedFiles.flatMap(({ file, sha256, sources, excluded }) => {
    const text = sql[file];
    if (text === undefined) return [];
    const changed = createHash('sha256').update(text).digest('hex') !== sha256;
    return [
      ...(changed ? [`${file} changed: review its sources, then update its sha256`] : []),
      ...sources.filter((s) => !text.includes(s.id)).map((s) => `${s.id} is not in ${file}`),
      ...claimProblems(
        sources.map((s) => ({ ...s, name: s.id })),
        allowances,
      ),
      ...(excluded
        ? sources.flatMap((s) =>
            released
              .filter(([path, body]) => path !== file && body.includes(s.id))
              .map(([path]) => `${s.id} is excluded from release but is in ${path}`),
          )
        : []),
    ];
  });
  return [
    ...checkList(
      'seed file',
      found,
      seedFiles.map((s) => s.file),
    ),
    ...listed,
  ];
}
