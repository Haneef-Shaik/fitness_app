// QA-2 box 1: does every repo path a current document names exist?
// usage (from the repo root): node docs/evidence/QA-2/tools/path-check.mjs . <file>...
// Pulls repo-path-like tokens (docs/…, scripts/…, apps/…, packages/…, supabase/…, .claude/…,
// .github/…, var/…) and relative Markdown links out of each file and prints every one that does not
// exist. Resolved without a report: globs (a token followed by `*`), placeholders (<ID>, NN, {…},
// …), and the short names docs/09, docs/22 and docs/23 when a docs/NN-*.md file exists.
// With --max N it exits 1 when more than N are unresolved, so a new missing path fails a re-run.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const argv = process.argv.slice(2);
const maxAt = argv.indexOf("--max");
const max = maxAt >= 0 ? Number(argv[maxAt + 1]) : Infinity;
const [repo, ...files] = maxAt >= 0 ? argv.filter((_, i) => i !== maxAt && i !== maxAt + 1) : argv;
const ROOTS = "(?:docs|scripts|apps|packages|supabase|services|infra|\\.claude|\\.github|\\.agents|var)";
const TOKEN = new RegExp(`(?<![\\w/-])(?:\\./)?(${ROOTS}/[\\w./@-]*[\\w/])([-.]?\\*)?`, "g");
const LINK = /\]\(([^)\s#]+)(?:#[^)]*)?\)/g;
const numbered = new Set(readdirSync(join(repo, "docs")).map(f => f.match(/^(\d\d)-.*\.md$/)?.[1]).filter(Boolean));

const resolved = p =>
  /[<>{}…]|\.\.\.|\/NN\b/.test(p) ||
  existsSync(join(repo, p.replace(/\/$/, ""))) ||
  (/^docs\/\d\d$/.test(p) && numbered.has(p.slice(5)));

let missing = 0;
let checked = 0;
for (const f of files) {
  readFileSync(join(repo, f), "utf8").split("\n").forEach((line, i) => {
    const hits = new Map();
    for (const m of line.matchAll(TOKEN)) if (!m[2]) hits.set(m[1], "path");
    for (const m of line.matchAll(LINK)) {
      if (/^(https?:|mailto:)/.test(m[1])) continue;
      hits.set(normalize(join(dirname(f), decodeURIComponent(m[1]))), "link");
    }
    for (const [p, kind] of hits) {
      checked++;
      if (resolved(p)) continue;
      missing++;
      console.log(`${f}:${i + 1}: missing ${kind} ${p}`);
    }
  });
}
console.log(`checked ${checked} path tokens and links in ${files.length} files; unresolved ${missing}`);
if (missing > max) {
  console.error(`more than the recorded ${max} unresolved: a new path needs a disposition`);
  process.exit(1);
}
