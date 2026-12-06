// SC-4 evidence: sign the seeded member in through the app's real sign-in screen on emulator-5554 (AVD fitlog-test).
//   node docs/evidence/SC-4/tools/signin.mjs <credentials file>
// Clears the app's data first so each run starts signed out. The password is typed, never printed.
import { readFileSync } from 'node:fs';
import { avdName, find, has, hideKeyboard, sh, sleep, tapAt, waitFor } from './ui.mjs';

const PKG = 'com.fitlog.app';
const creds = JSON.parse(readFileSync(process.argv[2], 'utf8')).users.member;
if (avdName() !== 'fitlog-test') throw new Error('this serial is not the fitlog-test AVD');
sh('settings', 'put', 'system', 'font_scale', '1.0');
sh('pm', 'clear', PKG);
sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`);
if (!waitFor('Forgot password?', { seconds: 30 })) throw new Error('sign-in screen did not appear');
const field = (label) => {
  const hit = find(label, { last: true });
  if (!hit) throw new Error(`no ${label} field`);
  tapAt(hit);
  sleep(1);
};
// Typed in short pieces: one long `input text` can be cut short while the field re-renders.
const typeSlowly = (value) => {
  for (let i = 0; i < value.length; i += 6) {
    sh('input', 'text', `'${value.slice(i, i + 6)}'`);
    sleep(0.3);
  }
};
field('Email');
typeSlowly(creds.email);
field('Password');
typeSlowly(creds.password);
hideKeyboard();
const button = find('Sign in', { last: true });
tapAt(button);
sleep(10);
if (!waitFor('Today', { seconds: 30 }) || has('Forgot password?'))
  throw new Error('no Today tab after sign-in: sign-in failed');
console.log(`signed in as the seeded member (${creds.email})`);
