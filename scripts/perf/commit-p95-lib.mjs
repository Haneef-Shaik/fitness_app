// Parsing, statistics and the evidence file for the MB-3 durable-commit measurement (docs/evidence/MB-3/commit-p95-procedure.md).
// Pure functions: scripts/perf/commit-p95.mjs does the adb work and calls these.
export const TAG = 'FITLOG_MB3_COMMIT_BENCHMARK';
export const BAR = { p95Ms: 100, commits: 200, sessions: 20 };

/** The text after `TAG <kind> ` on a logcat line, with the quotes React Native may put around a message removed. */
function payload(line, kind) {
  const at = line.indexOf(`${TAG} ${kind}`);
  if (at < 0) return null;
  return line
    .slice(at + TAG.length + kind.length + 1)
    .trim()
    .replace(/^'|'$/g, '');
}

/** Reads the benchmark's log lines. Throws on a log that is partial, malformed or inconsistent, so a bad run is never summarized. */
export function parseLog(text) {
  const lines = text.split('\n');
  const failure = lines.map((l) => payload(l, 'error')).find((p) => p !== null);
  if (failure) throw new Error(`The benchmark reported an error: ${failure}`);
  const metas = lines.map((l) => payload(l, 'meta')).filter((p) => p !== null);
  if (metas.length !== 1) throw new Error(`Expected one meta line, found ${metas.length}`);
  if (!lines.some((l) => payload(l, 'done') !== null))
    throw new Error('The run did not finish: there is no done line');
  const meta = JSON.parse(metas[0]);
  const rows = lines
    .map((l) => payload(l, 'samples'))
    .filter((p) => p !== null)
    .flatMap((p) => JSON.parse(p));
  if (rows.length !== meta.count)
    throw new Error(`The meta line says ${meta.count} samples but ${rows.length} were logged`);
  const samples = rows.map(([session, index, ms]) => {
    if (![session, index, ms].every(Number.isFinite) || ms < 0)
      throw new Error(`Malformed sample ${JSON.stringify([session, index, ms])}`);
    return { session, index, ms };
  });
  if (meta.durableCommits !== samples.length)
    throw new Error(
      `${samples.length} commits were timed but ${meta.durableCommits} are in the durable outbox`,
    );
  return { meta, samples };
}

/** Nearest-rank percentile, computed here from the raw samples and not taken from the app. */
export function percentile(values, p) {
  if (values.length === 0) throw new Error('No samples');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil((p / 100) * sorted.length)) - 1];
}

export function stats(samples) {
  const ms = samples.map((s) => s.ms);
  return {
    count: ms.length,
    sessions: new Set(samples.map((s) => s.session)).size,
    min: Math.min(...ms),
    p50: percentile(ms, 50),
    p95: percentile(ms, 95),
    p99: percentile(ms, 99),
    max: Math.max(...ms),
    mean: ms.reduce((a, b) => a + b, 0) / ms.length,
  };
}

/** What kind of device this was: the heading and the verdict follow from it, never from the number. */
export function classifyDevice({ serial, qemu, referenceDevice }) {
  if (serial.startsWith('emulator-') || qemu) return 'emulator';
  return referenceDevice ? 'reference' : 'physical-unnamed';
}

const HEADINGS = {
  emulator: 'Indicative, emulator, not the reference device',
  'physical-unnamed': 'Physical device, not named as the reference device',
  reference: 'Reference device run',
};

const f1 = (n) => n.toFixed(1);

export function renderEvidence({ result, device, build, kind, referenceDevice, generatedAt, raw }) {
  const s = stats(result.samples);
  const meetsSample = s.count >= BAR.commits && s.sessions >= BAR.sessions;
  const under = s.p95 < BAR.p95Ms;
  const reference = kind === 'reference';
  const verdict = reference
    ? meetsSample && under
      ? 'Meets the bar on the reference device: p95 is under 100 ms over at least 200 commits in 20 sessions.'
      : `Does not meet the bar on the reference device: ${meetsSample ? '' : 'sample too small; '}${under ? '' : 'p95 is not under 100 ms.'}`.trim()
    : 'This run does not decide Done-when box 4. The box needs the same measurement on the reference Android device, and an emulator number is never recorded as that result.';
  return [
    `# MB-3 durable commit time: ${HEADINGS[kind]}`,
    '',
    `> **${HEADINGS[kind]}.** ${verdict}`,
    '',
    `Generated ${generatedAt} by \`scripts/perf/commit-p95.mjs\` from the raw log lines in the appendix.`,
    '',
    '## Result',
    '',
    '| Measure | Value |',
    '|---|---|',
    `| Commits timed | ${s.count} |`,
    `| Workouts (sessions) | ${s.sessions} |`,
    `| p50 | ${f1(s.p50)} ms |`,
    `| **p95** | **${f1(s.p95)} ms** |`,
    `| p99 | ${f1(s.p99)} ms |`,
    `| max | ${f1(s.max)} ms |`,
    `| mean | ${f1(s.mean)} ms |`,
    `| min | ${f1(s.min)} ms |`,
    `| Sample size bar (200 commits, 20 sessions) | ${meetsSample ? 'met' : 'not met'} |`,
    `| p95 under 100 ms | ${under ? 'yes' : 'no'} (${HEADINGS[kind]}) |`,
    '',
    '## Method',
    '',
    '- Time measured: `store.logSet(...)` called to resolved. The store resolves only after the encrypted cache write has finished, so this is the time to the durable acknowledgement. Timer: `performance.now()` around that one call.',
    '- Real code: the production `createMemberStore` and the production SQLCipher cache (`cache.native.ts`), unchanged. Offline, so every commit stays in the outbox, as in a gym with no signal.',
    `- History before the first commit: ${result.meta.config.history.exercises} exercises, ${result.meta.config.history.foods} foods, ${result.meta.config.history.completedSessions} completed workouts of ${result.meta.config.history.setsPerSession} sets, ${result.meta.config.history.meals} meals, ${result.meta.config.history.bodyEntries} body entries. Data in the cache: ${(result.meta.cacheBytes.start / 1024).toFixed(0)} KiB at the start, ${(result.meta.cacheBytes.end / 1024).toFixed(0)} KiB at the end.`,
    `- ${result.meta.config.sessions} workouts of ${result.meta.config.commitsPerSession} commits, ${result.meta.config.pauseMs} ms between commits, each commit a different set so the double-tap guard never drops one. A commit that was not queued stops the run.`,
    `- Check after the run: ${result.meta.durableCommits} set commits found in the durable outbox, equal to the ${s.count} timed.`,
    '- Percentiles: nearest rank, recomputed by the script from the raw samples.',
    '',
    '## Device and build',
    '',
    '| Item | Value |',
    '|---|---|',
    `| Device class | ${kind} |`,
    ...(referenceDevice ? [`| Named as the reference device | ${referenceDevice} |`] : []),
    `| Model | ${device.manufacturer} ${device.model} |`,
    `| Android | ${device.release} (API ${device.sdk}), ${device.abi} |`,
    `| Serial | ${device.serial} |`,
    `| Emulator | ${device.qemu ? 'yes' : 'no'} |`,
    `| Package | ${build.packageName} |`,
    `| Release build (not debuggable) | ${build.release ? 'yes' : 'NO'} |`,
    `| App version | ${build.versionName} |`,
    `| APK SHA-256 | ${build.apkSha256 ?? 'not recorded'} |`,
    `| Run started | ${result.meta.startedAt} |`,
    '',
    '## Appendix: raw log lines',
    '',
    '```',
    ...raw,
    '```',
    '',
  ].join('\n');
}
