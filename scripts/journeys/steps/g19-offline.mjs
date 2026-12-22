// G19.app (box 2, AC13): a cold start with no network reaches the gym card as kept on this phone, and a check-in made there waits on the
// phone. The proxy refuses every request before the app is started, so nothing in this start can have come from the server. The journey
// then lets the network back and judges the delivery on the server.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ID } from '../config.mjs';
import { adbAsync, screenshotAsync } from '../device.mjs';
import {
  dump,
  oneCheckin,
  openCardLink,
  PROBE_LABELS,
  SAVED_LINE,
  waitFor,
} from './g19-timing.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function run({ serial, dir, state, proxy, network }) {
  const prepared = state.prepared;
  const poster = prepared?.flowEnv?.POSTER_TEXT;
  if (!poster) throw new Error('the journey seeded no poster text');
  if (network === 'direct') throw new Error('an offline start needs the proxy to refuse requests');
  const shot = async (name) =>
    writeFileSync(join(dir, `${name}.png`), await screenshotAsync(serial));
  const problems = [];

  // The card was on screen online just before (the join), so it and the link are kept on the phone.
  await sleep(3000);
  proxy.setMode({ mode: 'offline' });
  await adbAsync(serial, ['shell', 'am', 'force-stop', APP_ID], { allowFailure: true });
  await sleep(1500);
  await openCardLink(serial, prepared.gymId);
  await waitFor(serial, 'Check in', 90_000);
  const card = (await dump(serial)) ?? '';
  await shot('offline-cold-start-card');
  if (!card.includes(SAVED_LINE))
    problems.push('the offline card does not say it is the copy kept on this phone');

  const made = await oneCheckin(serial, poster, PROBE_LABELS);
  if (!made) problems.push('the offline check-in logged no drawn result');
  await waitFor(serial, 'Done', 15_000);
  const result = (await dump(serial)) ?? '';
  await shot('offline-check-in-result');
  const words = prepared.flowEnv;
  if (!result.includes(words.T_CHECKIN_SAVED))
    problems.push('the offline result does not say the check-in is saved');
  // Back on the card, the check-in is listed as waiting on the phone, not as a visit the gym holds.
  const done = await waitFor(serial, 'Done', 15_000);
  await adbAsync(serial, ['shell', 'input', 'tap', String(done.x), String(done.y)]);
  let listed = false;
  for (let n = 0; n < 20 && !listed; n += 1) {
    await sleep(500);
    listed = ((await dump(serial)) ?? '').includes(words.T_PENDING_STANDING);
  }
  await shot('offline-card-waiting');
  if (!listed) problems.push('the card does not list the check-in as saved on this phone');
  return { problems, savedLine: card.includes(SAVED_LINE), checkinDrawnMs: made?.drawn ?? null };
}
