// A step that only waits (G19.app: a check-in made offline must stay queued for a while before the connection returns, so that the time it
// is delivered at differs from the time it was scanned at and the journey can see the original time was kept).
export async function run({ args = {} }) {
  const ms = Number(args.ms);
  if (!(ms >= 0 && ms <= 120_000)) throw new Error('pause needs ms from 0 to 120000');
  await new Promise((done) => setTimeout(done, ms));
  return { waitedMs: ms };
}
