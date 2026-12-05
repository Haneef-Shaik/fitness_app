import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, freemem, loadavg, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { invokedDirectly, LOCAL_API_URL, localDatabase, REPO_ROOT } from './local-stack.mjs';
import { runSuite } from './identity-harness.mjs';
import { activeAccount, createGym, grantRole, noticeVersions, purgeGyms } from './gym-fixtures.mjs';
import {
  commit,
  importRows,
  ok,
  payAmount,
  preview,
  register,
  savePlan,
  today,
} from './g17-fixtures.mjs';

// G17.api box 4 (PRD NF-02): the owner's register list answers with a p95 under 300 ms for a 1,000-member tenant, measured over at
// least 500 requests with at most 20 in flight. THIS IS A LOCAL REPLAY WITH SYNTHETIC DATA, NOT A HOSTED STAGING RUN: the
// database, PostgREST and this client share one machine. The numbers show the query shape and indexes are sound; they are not a
// statement about a hosted environment. Set G17_PERF_EVIDENCE=<directory> to write the record (docs/evidence/G17.api/).

const MEMBERS = 1000;
const REQUESTS = 600;
const WARM_UP = 30;
const CONCURRENCY = 20;
const BUDGET_MS = 300;
const PAYERS = 300;

const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

/** The request mix of an owner at the counter: first pages, deeper pages, search, and the common filters. */
function queryFor(i) {
  const mix = [
    {},
    { limit: 100 },
    { after: 50 + (i % 19) * 50 },
    { after: 100 + (i % 9) * 100, limit: 100 },
    { q: `Perf ${100 + (i % 800)}` },
    { q: String(100 + (i % 800)) },
    { status: 'active' },
    { status: 'lapsed', limit: 100 },
    { due: 'any' },
    { due: 'overdue', limit: 100 },
    { tag: 'vip' },
    { link: 'unlinked', after: 200 },
  ];
  return mix[i % mix.length];
}

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  try {
    const owner = await activeAccount(h, 'perf-owner', notices);
    const manager = await activeAccount(h, 'perf-manager', notices);
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await savePlan(h, owner, gym, { code: 'MONTH', name: 'One month', feePaise: 100000 });
    const started = performance.now();
    const rows = importRows(MEMBERS, {
      prefix: 'Perf',
      extra: (i) => ({
        plan_code: i % 10 < 8 ? 'MONTH' : '',
        starts_on: i % 10 < 8 ? today(-(i % 75) + 10) : '',
        opening_due: i % 10 === 9 ? '1500.50' : '',
        tags: i % 10 === 0 ? 'vip' : '',
      }),
    });
    if (process.env.G17_PERF_KEEP) console.log(`kept gym ${gym} owner ${owner.id}`);
    const first = await preview(h, owner, gym, rows);
    const tenant = ok(first.out, 'preview of the tenant');
    assert.equal(tenant.summary.errors, 0, 'the synthetic file is clean');
    ok(
      await commit(
        h,
        owner,
        gym,
        first.batchId,
        tenant.previewHash,
        rows.map((r) => r.row),
      ),
      'commit',
    );
    const ids = (
      await h.call(`/rest/v1/gym_members?gym_id=eq.${gym}&select=id&limit=${PAYERS}&order=number`, {
        admin: true,
      })
    ).data.map((r) => r.id);
    let next = 0;
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        while (next < ids.length)
          ok((await payAmount(h, owner, gym, ids[next++], 50000)).out, 'payment');
      }),
    );
    // Statistics for the tables just bulk-loaded; a hosted database gets the same from autovacuum long before an owner has 1,000 members.
    const db = localDatabase({
      projectDir: options.projectDir ?? REPO_ROOT,
      expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
    });
    const analysed = db.psql(['-q', '-c', 'analyze']);
    assert.equal(analysed.status, 0, analysed.stderr);
    const seedSeconds = (performance.now() - started) / 1000;

    await check(
      `owner register list: p95 under ${BUDGET_MS} ms over ${REQUESTS} requests, at most ${CONCURRENCY} in flight, ${MEMBERS} members`,
      async () => {
        // The tenant really holds 1,000 members: ten full pages of 100 by cursor, each member once.
        const seen = new Set();
        let cursor;
        for (let page = 0; page < 12; page += 1) {
          const out = ok(
            await register(h, owner, gym, { limit: 100, ...(cursor ? { after: cursor } : {}) }),
            'page',
          );
          out.rows.forEach((r) => seen.add(r.id));
          cursor = out.nextCursor;
          if (!cursor) break;
        }
        assert.equal(seen.size, MEMBERS);
        const latencies = [];
        const byShape = new Map();
        const failures = [];
        let issued = 0;
        let inFlight = 0;
        let peak = 0;
        const worker = async () => {
          while (issued < WARM_UP + REQUESTS) {
            const n = issued++;
            const user = n % 5 === 0 ? manager : owner;
            inFlight += 1;
            peak = Math.max(peak, inFlight);
            const t0 = performance.now();
            const out = await register(h, user, gym, queryFor(n));
            const ms = performance.now() - t0;
            inFlight -= 1;
            if (!out.ok || !Array.isArray(out.data?.rows))
              failures.push(`${JSON.stringify(queryFor(n))}: ${out.status}`);
            else if (n >= WARM_UP) {
              latencies.push(ms);
              const shape = Object.keys(queryFor(n)).sort().join('+') || 'default';
              byShape.set(shape, [...(byShape.get(shape) ?? []), ms]);
            }
          }
        };
        const wall0 = performance.now();
        await Promise.all(Array.from({ length: CONCURRENCY }, worker));
        const wallSeconds = (performance.now() - wall0) / 1000;
        assert.deepEqual(failures, [], 'every request succeeded');
        assert.equal(latencies.length, REQUESTS);
        assert.ok(peak <= CONCURRENCY, `peak in flight ${peak}`);
        const sorted = [...latencies].sort((a, b) => a - b);
        const record = {
          label: 'local replay, synthetic data, not a hosted staging run',
          measuredAt: new Date().toISOString(),
          method:
            'RPC gym_register_v1 through PostgREST with a user JWT; client-side wall time per request; 30 warm-up requests discarded',
          endpoint: 'gym_register_v1',
          requestMix:
            'default page, 100-row page, keyset cursors, name and phone-digit search, status, due, overdue, tag and link filters; every fifth request as a manager',
          dataShape: {
            members: MEMBERS,
            withMembershipPercent: 80,
            withOpeningDuePercent: 10,
            taggedPercent: 10,
            membersWithPayments: PAYERS,
            tenants: 1,
            seededInSeconds: Math.round(seedSeconds),
          },
          concurrency: { workers: CONCURRENCY, peakInFlight: peak },
          requests: REQUESTS,
          warmUpRequests: WARM_UP,
          wallSeconds: Number(wallSeconds.toFixed(2)),
          throughputPerSecond: Number((REQUESTS / wallSeconds).toFixed(1)),
          latencyMs: {
            min: Number(sorted[0].toFixed(1)),
            p50: Number(percentile(sorted, 50).toFixed(1)),
            p90: Number(percentile(sorted, 90).toFixed(1)),
            p95: Number(percentile(sorted, 95).toFixed(1)),
            p99: Number(percentile(sorted, 99).toFixed(1)),
            max: Number(sorted.at(-1).toFixed(1)),
          },
          p95ByQueryShapeMs: Object.fromEntries(
            [...byShape].map(([shape, list]) => {
              const s = [...list].sort((a, b) => a - b);
              return [shape, Number(percentile(s, 95).toFixed(1))];
            }),
          ),
          budgetMs: BUDGET_MS,
          passed: percentile(sorted, 95) < BUDGET_MS,
          hardware: {
            platform: `${platform()} ${release()}`,
            cpu: cpus()[0]?.model ?? 'unknown',
            cores: cpus().length,
            memoryGiB: Number((totalmem() / 2 ** 30).toFixed(1)),
            freeMemoryGiB: Number((freemem() / 2 ** 30).toFixed(1)),
            loadAverage1m5m: loadavg()
              .slice(0, 2)
              .map((n) => Number(n.toFixed(1))),
            node: process.version,
            database:
              'Postgres in a local Docker container (Supabase local stack), same machine as the client',
          },
          notStaging:
            'Not measured on a hosted staging environment: none exists. A hosted run needs the owner to provide one (see the handoff).',
        };
        if (process.env.G17_PERF_EVIDENCE) {
          mkdirSync(process.env.G17_PERF_EVIDENCE, { recursive: true });
          writeFileSync(
            join(process.env.G17_PERF_EVIDENCE, 'register-p95.json'),
            `${JSON.stringify(record, null, 2)}\n`,
          );
        }
        console.log(
          `register p95 ${record.latencyMs.p95} ms (p50 ${record.latencyMs.p50}, p99 ${record.latencyMs.p99}) over ${REQUESTS} requests, peak ${peak} in flight, ${MEMBERS} members; ${record.label}`,
        );
        assert.ok(record.passed, `p95 ${record.latencyMs.p95} ms is not under ${BUDGET_MS} ms`);
      },
    );
  } finally {
    const problems = process.env.G17_PERF_KEEP ? [] : await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('register performance', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
