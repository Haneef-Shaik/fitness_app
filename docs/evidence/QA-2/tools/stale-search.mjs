// usage: node search.mjs <repo> <fileList> [--lines]
import { readFileSync } from "node:fs";
import { join } from "node:path";
const [repo, list, mode] = process.argv.slice(2);
const PATTERNS = {
  S1_services_api: /services\/api/,
  S2_uv_run: /\buv run\b/,
  S3_jest_config_js: /jest\.config\.js\b/,
  S4_docs_numbered_missing: /docs\/(0[0-8]|1[0-9]|2[01])-/,
  S5_Maestro: /maestro/i,
  S6_config_py: /config\.py\b/,
  S7_alembic: /alembic/i,
  S8_pytest: /pytest/i,
  S9_pydantic: /pydantic/i,
  S10_FastAPI: /fastapi/i,
  S11_Sentry: /sentry/i,
  S12_old_invariant_ids: /\(I([1-9]|1[0-9]|2[0-9])\)|\bI(1[0-9]|2[0-9])\b/,
  S13_python_tooling: /\b(uvicorn|requirements\.txt|pyproject\.toml|\.venv|poetry)\b/,
  S14_v2_develop: /v2\/develop/,
  S15_status_next: /status\.mjs next/,
  S16_apps_api_or_web: /apps\/(api|web|admin)\b/,
  S17_docs_numbered_short: /docs\/(0[0-8]|1[0-9]|2[01])\b/,
  S18_numbered_doc_file: /(^|[^\w/])(0[0-8]|1[0-9]|2[01])-[A-Z][A-Z-]+(\.md)?/,
};
const files = readFileSync(list, "utf8").split("\n").filter(Boolean)
  .filter(f => !/(pnpm-lock\.yaml|\.(png|jpg|jpeg|gif|webp|docx|pdf|ttf|otf|ico|mp4|zip))$/i.test(f));
const out = {};
for (const f of files) {
  let text;
  try { text = readFileSync(join(repo, f), "utf8"); } catch { continue; }
  text.split("\n").forEach((l, i) => {
    for (const [k, re] of Object.entries(PATTERNS)) {
      if (!re.test(l)) continue;
      ((out[f] ??= {})[k] ??= []).push(i + 1);
      if (mode === "--lines") console.log(`${f}:${i + 1}:${k.split("_")[0]}: ${l.trim().slice(0, 220)}`);
    }
  });
}
if (mode !== "--lines") {
  for (const [f, ks] of Object.entries(out)) {
    console.log(f + "  " + Object.entries(ks).map(([k, v]) => `${k.split("_")[0]}x${v.length}`).join(" "));
  }
}
