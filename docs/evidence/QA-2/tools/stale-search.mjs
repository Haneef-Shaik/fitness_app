// QA-2 box 1: search tracked text files for names of the removed v1 stack and of deleted documents.
// usage (from the repo root):
//   git ls-files > /tmp/qa2-files.txt
//   node docs/evidence/QA-2/tools/stale-search.mjs . /tmp/qa2-files.txt [--lines] [--max N]
// Prints hits per file (or every hit line with --lines). Files under docs/evidence/QA-2/ and
// docs/plan/runs/QA-2/ quote the patterns and are skipped. With --max N it exits 1 when more than
// N hit lines are found, so a re-run fails if a new stale reference appears.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const PATTERNS = {
  S1_services: /services\/(api|worker|web)\b/,
  S2_uv_run: /\buv (run|sync|pip)\b/,
  S3_jest_config_js: /jest\.config\.js\b/,
  S4_docs_numbered_missing: /docs\/(0[0-8]|1[0-9]|2[01])-/,
  S5_Maestro: /maestro/i,
  S6_config_py: /config\.py\b/,
  S7_alembic: /alembic/i,
  S8_pytest: /pytest/i,
  S9_pydantic: /pydantic/i,
  S10_FastAPI: /fastapi/i,
  S11_Sentry: /sentry/i,
  // `I16..4` in ffmpeg/x264 encoder logs is a macroblock statistic, not an invariant id.
  S12_old_invariant_ids: /\(I([1-9]|1[0-9]|2[0-9])\)|\bI(1[0-9]|2[0-9])\b(?!\.\.)/,
  S13_python_tooling: /\b(uvicorn|requirements[\w-]*\.txt|pyproject\.toml|poetry|sqlalchemy|celery|ruff|mypy)\b|(^|[^\w])\.venv\b|\bpython3? -m\b|\bpip install\b/i,
  S14_v2_develop: /v2\/develop/,
  S15_status_next: /status\.mjs next/,
  S16_missing_folders: /\b(apps\/(api|web|admin)|packages\/api-types|infra\/|app\/(routers|api\/v1|seed)\/)/,
  S17_docs_numbered_short: /docs\/(0[0-8]|1[0-9]|2[01])\b/,
  S18_numbered_doc_file: /(^|[^\w])(0[0-8]|1[0-9]|2[01])-[A-Z][A-Z-]+(\.md)?/,
  S19_v1_build_tools: /\b(docker[- ]compose|make (dev|test|up|migrate)|detox)\b|\bMakefile\b/i,
  S20_v1_docs_and_scripts: /docs\/(TODO|data-sources|nfr-evidence|a11y-audit|PRD-GYMS|SYSTEM-ARCHITECTURE)\.md|docs\/(design|wireframes|prompts|preview|store|measurements)\/|(?<![\w-])scripts\/[\w-]+\.(sh|py)\b|(?<![\w-])scripts\/talkback\//,
};

const SKIP_OWN = /^(docs\/evidence\/QA-2\/|docs\/plan\/runs\/QA-2\/)/;
const SKIP_FILE = /(pnpm-lock\.yaml|\.(png|jpg|jpeg|gif|webp|docx|pdf|ttf|otf|ico|mp4|zip))$/i;

export function search(repo, files) {
  const hits = [];
  for (const f of files) {
    if (SKIP_OWN.test(f) || SKIP_FILE.test(f)) continue;
    let text;
    try { text = readFileSync(join(repo, f), "utf8"); } catch { continue; }
    text.split("\n").forEach((line, i) => {
      const ids = Object.entries(PATTERNS).filter(([, re]) => re.test(line)).map(([k]) => k.split("_")[0]);
      if (ids.length) hits.push({ file: f, line: i + 1, ids, text: line.trim().slice(0, 200) });
    });
  }
  return hits;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const [repo, list] = args;
  const maxAt = args.indexOf("--max");
  const max = maxAt >= 0 ? Number(args[maxAt + 1]) : Infinity;
  const hits = search(repo, readFileSync(list, "utf8").split("\n").filter(Boolean));
  if (args.includes("--lines")) {
    for (const h of hits) console.log(`${h.file}:${h.line}:${h.ids.join(",")}: ${h.text}`);
  } else {
    const byFile = new Map();
    for (const h of hits) {
      const c = byFile.get(h.file) ?? {};
      for (const id of h.ids) c[id] = (c[id] ?? 0) + 1;
      byFile.set(h.file, c);
    }
    for (const [f, c] of byFile) console.log(`${f}  ${Object.entries(c).map(([k, v]) => `${k}x${v}`).join(" ")}`);
  }
  console.log(`${hits.length} hit line(s) in ${new Set(hits.map(h => h.file)).size} file(s)`);
  if (hits.length > max) {
    console.error(`more than the recorded ${max} hit lines: a new reference needs a disposition`);
    process.exit(1);
  }
}
