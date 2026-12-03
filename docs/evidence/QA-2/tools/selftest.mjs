// QA-2: proves the two search tools can fail. Plants one stale line per stale-search pattern and a
// set of missing paths in a throw-away folder, and checks that every one is reported and that
// --max makes both tools exit 1.
// usage (from the repo root): node docs/evidence/QA-2/tools/selftest.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PATTERNS, search } from "./stale-search.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PLANTED = {
  S1: "run it from services/api first",
  S2: "uv run pytest",
  S3: "see jest.config.js",
  S4: "read docs/12-SYSTEM.md",
  S5: "the Maestro flows",
  S6: "app/config.py holds it",
  S7: "alembic upgrade head",
  S8: "pytest -q",
  S9: "pydantic models",
  S10: "FastAPI routers",
  S11: "Sentry DSN",
  S12: "invariant (I17)",
  S13: "source .venv/bin/activate",
  S14: "branch from v2/develop",
  S15: "status.mjs next --slots 3",
  S16: "edit app/routers/users.py",
  S17: "as docs/11 says",
  S18: "see 15-UI-KINETIC.md",
  S19: "docker compose up",
  S20: "run scripts/e2e.sh",
};

const repo = mkdtempSync(join(tmpdir(), "qa2-selftest-"));
try {
  assert.deepEqual(Object.keys(PLANTED).sort(), Object.keys(PATTERNS).map(k => k.split("_")[0]).sort(),
    "every pattern has a planted line");
  mkdirSync(join(repo, "docs"));
  const lines = Object.values(PLANTED);
  writeFileSync(join(repo, "docs", "planted.md"), lines.join("\n") + "\n");
  writeFileSync(join(repo, "files.txt"), "docs/planted.md\n");

  const hits = search(repo, ["docs/planted.md"]);
  for (const [id, text] of Object.entries(PLANTED)) {
    const hit = hits.find(h => h.line === lines.indexOf(text) + 1);
    assert.ok(hit && hit.ids.includes(id), `${id} reports its planted line "${text}"`);
  }
  const clean = [
    "pnpm check and pnpm backend:test on main; apps/mobile/jest.config.cjs",
    "[libx264 @ 0x13b104f00] mb I  I16..4: 55.1% 31.9% 12.9%",
    "[setup](dry-run-scripts/dryrun-setup.sh) sets up the clone",
  ].join("\n");
  writeFileSync(join(repo, "docs", "clean.md"), clean + "\n");
  assert.equal(search(repo, ["docs/clean.md"]).length, 0, "current names are not reported");

  const s = spawnSync(process.execPath, [join(here, "stale-search.mjs"), repo, join(repo, "files.txt"), "--max", "0"]);
  assert.equal(s.status, 1, "stale-search --max 0 exits 1 on a hit");

  writeFileSync(join(repo, "docs", "paths.md"),
    "See docs/nowhere.md, ./scripts/gone.mjs, [x](missing.md), docs/evidence/OW-* and docs/NN.\n");
  const out = execFileSync(process.execPath, [join(here, "path-check.mjs"), repo, "docs/paths.md"], { encoding: "utf8" });
  for (const p of ["docs/nowhere.md", "scripts/gone.mjs", "docs/missing.md"]) {
    assert.match(out, new RegExp(`missing \\w+ ${p.replace(/\./g, "\\.")}`), `path-check reports ${p}`);
  }
  assert.doesNotMatch(out, /OW|docs\/NN/, "globs and placeholders are not reported");
  const p = spawnSync(process.execPath, [join(here, "path-check.mjs"), repo, "docs/paths.md", "--max", "2"]);
  assert.equal(p.status, 1, "path-check --max 2 exits 1 on three missing paths");
  console.log(`selftest passed: ${Object.keys(PLANTED).length} patterns each report their planted line; both tools fail past --max`);
} finally {
  rmSync(repo, { recursive: true, force: true });
}
