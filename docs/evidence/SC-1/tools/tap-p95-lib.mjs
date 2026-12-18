// Parsing, statistics and the evidence text for SC-1 box 3: tap-to-durable p95 through the UI.
// Pure functions; tap-p95.mjs does the adb work. The app side is apps/mobile/src/features/training/logger/tap-timing.ts.
export const TAG = 'FITLOG_SC1_TAP';
export const BAR = { p95Ms: 100, commits: 200, sessions: 20 };
/** A touch reaches the press handler within this; more means the two clocks do not agree and the run proves nothing. */
const MAX_DISPATCH_MS = 2000;

/** The JSON after `TAG ` on a logcat line (React Native may quote the message). */
function payload(line, suffix = '') {
  const marker = `${TAG}${suffix} `;
  const at = line.indexOf(marker);
  if (at < 0) return null;
  return line
    .slice(at + marker.length)
    .trim()
    .replace(/^'|'$/g, '');
}

/** Reads a run's lines. Throws on an error line, a missing done line, a malformed sample or clocks that disagree. */
export function parseLog(text) {
  const lines = text.split('\n');
  const failure = lines.map((l) => payload(l, '_ERROR')).find((p) => p !== null);
  if (failure) throw new Error(`The benchmark reported an error: ${failure}`);
  const done = lines.map((l) => payload(l, '_DONE')).filter((p) => p !== null);
  if (done.length !== 1) throw new Error(`Expected one done line, found ${done.length}`);
  const summary = JSON.parse(done[0]);
  const samples = lines
    .map((l) => payload(l))
    .filter((p) => p !== null && p.startsWith('{'))
    .map((p) => JSON.parse(p));
  for (const s of samples) {
    const values = [s.touchToDurableMs, s.touchToHandlerMs, s.handlerToDurableMs];
    if (typeof s.session !== 'string' || !values.every(Number.isFinite))
      throw new Error(`Malformed sample ${JSON.stringify(s)}`);
    if (s.touchToHandlerMs < 0 || s.touchToHandlerMs > MAX_DISPATCH_MS)
      throw new Error(
        `Touch to handler took ${s.touchToHandlerMs} ms: the touch clock and the JS clock disagree`,
      );
    if (s.handlerToDurableMs < 0) throw new Error(`Negative commit time in ${JSON.stringify(s)}`);
  }
  if (summary.durableCommits !== samples.length)
    throw new Error(
      `${samples.length} commits were timed but ${summary.durableCommits} are in the durable outbox`,
    );
  return { summary, samples };
}

/** Nearest-rank percentile, computed here from the raw samples. */
export function percentile(values, p) {
  if (values.length === 0) throw new Error('No samples');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil((p / 100) * sorted.length)) - 1];
}

export function stats(values) {
  return {
    count: values.length,
    min: Math.min(...values),
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    p99: percentile(values, 99),
    max: Math.max(...values),
  };
}

export function verdict(samples) {
  const total = stats(samples.map((s) => s.touchToDurableMs));
  const sessions = new Set(samples.map((s) => s.session)).size;
  const enough = total.count >= BAR.commits && sessions >= BAR.sessions;
  return { total, sessions, enough, under: total.p95 < BAR.p95Ms };
}

const ms = (n) => `${n.toFixed(1)} ms`;
const row = (name, s) =>
  `| ${name} | ${s.count} | ${ms(s.min)} | ${ms(s.p50)} | **${ms(s.p95)}** | ${ms(s.p99)} | ${ms(s.max)} |`;

export function renderEvidence({ result, device, build, generatedAt, raw }) {
  const { samples } = result;
  const v = verdict(samples);
  const handler = stats(samples.map((s) => s.handlerToDurableMs));
  const dispatch = stats(samples.map((s) => s.touchToHandlerMs));
  const resumed = samples.every((s) => Number.isFinite(s.touchToResumeMs))
    ? stats(samples.map((s) => s.touchToResumeMs))
    : null;
  const probed = samples.every((s) => Number.isFinite(s.blockedBeforeHandlerMs));
  const blockedBefore = probed ? stats(samples.map((s) => s.blockedBeforeHandlerMs)) : null;
  const blockedAfter = probed ? stats(samples.map((s) => s.blockedHandlerToDurableMs)) : null;
  const outcome = !v.enough
    ? `**Not enough samples** (${v.total.count} commits in ${v.sessions} sessions; the bar needs ${BAR.commits} in ${BAR.sessions}).`
    : v.under
      ? `**Under the bar on this device:** p95 ${ms(v.total.p95)} < ${BAR.p95Ms} ms over ${v.total.count} commits in ${v.sessions} sessions.`
      : `**Over the bar on this device:** p95 ${ms(v.total.p95)} ≥ ${BAR.p95Ms} ms over ${v.total.count} commits in ${v.sessions} sessions.`;
  return [
    '# SC-1 tap-to-durable p95 through the UI',
    '',
    outcome,
    '',
    `Generated ${generatedAt} by \`docs/evidence/SC-1/tools/tap-p95.mjs\` from the raw log lines below.`,
    '',
    '## Device and build',
    '',
    `- Device: ${device.manufacturer} ${device.model}, Android ${device.release} (SDK ${device.sdk}), ${device.abi}, ${device.memTotal}. Physical phone: ${device.qemu ? 'no (emulator)' : 'yes'}.`,
    `- Build: ${build.packageName} ${build.versionName}, release (not debuggable), commit ${build.commit}, APK SHA-256 ${build.apkSha256 ?? 'not given'}.`,
    '',
    '## Method',
    '',
    '- The real logger (`LoggerView`) over the real member store and the real SQLCipher cache, offline, seeded with the MB-3 heavy member (`REALISTIC_HISTORY`: 238 exercises, 500 foods, 120 completed workouts, 600 meals), so the figure lines up with MB-3’s data-layer one.',
    '- `adb shell input tap` presses the pinned 96 dp action. It is Log set on the pad and End rest on the rest screen, so the taps alternate commit and rest; ten commits make a workout, which the benchmark screen then finishes, and twenty workouts make the run.',
    '- Measured per commit: from the touch event’s own time (`nativeEvent.timestamp`, the MotionEvent time on the monotonic clock) to the store’s durable acknowledgement (`performance.now()`, the same monotonic clock), read by a listener the store calls right after the encrypted local write has finished. The handler start is logged too, so the touch-to-handler part is visible and a clock mismatch is refused.',
    '- Also shown: when the press handler’s `await store.logSet` resumes. React re-renders the logger for the new snapshot before that, so the difference is the render cost, not part of the durable path.',
    '- Not included: the frame that shows the logged chip, and anything before Android delivers the touch to the app.',
    '- Percentiles are nearest rank over all samples, computed by the script.',
    '',
    '## Result',
    '',
    '| Interval | n | min | p50 | p95 | p99 | max |',
    '|---|---|---|---|---|---|---|',
    row('touch → durable', v.total),
    row('touch → handler', dispatch),
    row('handler → durable', handler),
    ...(resumed ? [row('touch → handler resumes (after the re-render)', resumed)] : []),
    ...(probed
      ? [
          row('JS thread blocked, touch → handler (probe)', blockedBefore),
          row('JS thread blocked, handler → durable (probe)', blockedAfter),
        ]
      : []),
    '',
    ...(probed
      ? [
          `JS stall probe (SC-1.perf box 2): a timer asked to run every 8 ms; a gap over 12 ms is a stall. ${samples.filter((s) => s.blockedBeforeHandlerMs > 0).length} of ${samples.length} commits had the JS thread blocked between the touch and the handler; the longest such block was ${ms(blockedBefore.max)}.`,
          '',
        ]
      : []),
    `Sessions: ${v.sessions}. Durable set commits found in the outbox: ${result.summary.durableCommits}.`,
    '',
    '## Raw lines',
    '',
    '```',
    ...raw,
    '```',
    '',
  ].join('\n');
}
