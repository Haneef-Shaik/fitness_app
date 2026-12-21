/**
 * The measurement seam of G19.app (AC08, NF-03). A build made with EXPO_PUBLIC_G19_PROBE=1 (never a store build) logs one line per
 * stage of a check-in, `FLCHECKIN <stage> <ms since the scan> <wall clock ms>`, and shows a field on the scan screen where a test
 * can put a poster text, because nobody can hold a QR code up to a camera under automation. The text goes down the same path as a
 * scan. The lines name no gym, member, poster or band. In every other build `mark` does nothing and the field is not drawn.
 */
export const probeOn = (): boolean => process.env.EXPO_PUBLIC_G19_PROBE === '1';

export const PROBE_LABELS = { field: 'G19 test poster text', button: 'G19 test scan' } as const;

let began: number | null = null;
/** Starts the clock at the decoded scan. */
export function beginCheckinProbe(now: () => number = Date.now): void {
  if (!probeOn()) return;
  began = now();
}
/** Logs a stage once the clock has started: `scan`, `durable` (the record is written) and `drawn` (the result is on the screen). */
export function markCheckinProbe(
  stage: 'scan' | 'durable' | 'drawn',
  now: () => number = Date.now,
  log: (line: string) => void = (line) => console.log(line),
): void {
  if (!probeOn() || began === null) return;
  const at = now();
  log(`FLCHECKIN ${stage} ${at - began} ${at}`);
}
