/**
 * Start-up timing (QA-3.cold). A build made with EXPO_PUBLIC_STARTUP_TRACE=1 writes one line per stage of a cold start to the log
 * (`FLTRACE <stage> <ms since the first mark> <wall clock ms>`), so a phone run can say where the time goes. In every other build
 * `mark` is a no-op and nothing is logged. Each stage is marked once.
 */
export function createStartupTrace(
  enabled: boolean,
  log: (line: string) => void,
  now: () => number,
): { mark: (stage: string) => void } {
  if (!enabled) return { mark: () => undefined };
  const seen = new Set<string>();
  let first: number | null = null;
  return {
    mark(stage) {
      if (seen.has(stage)) return;
      seen.add(stage);
      const at = now();
      first ??= at;
      log(`FLTRACE ${stage} ${at - first} ${at}`);
    },
  };
}

const trace = createStartupTrace(
  process.env.EXPO_PUBLIC_STARTUP_TRACE === '1',
  (line) => console.log(line),
  Date.now,
);

export const markStartup = trace.mark;
