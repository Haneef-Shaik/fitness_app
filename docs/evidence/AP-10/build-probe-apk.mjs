// AP-10's device-run build: scripts/journeys/build-apk.mjs's steps with one more value, EXPO_PUBLIC_HEALTH_PROBE=1, which
// limits every Health Connect read to records com.fitlog.app.journeys wrote and shows the test actions on connected apps.
// build() drops every EXPO_PUBLIC_ value from its environment, so the steps are repeated here from its exported parts.
//   JOURNEY_PORT_BLOCK=630 JOURNEY_PROJECT_ID=fitlog_ap10d_replay node docs/evidence/AP-10/build-probe-apk.mjs <out> <publishable key>
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sha256 } from '../../../scripts/journeys/apk-check.mjs';
import {
  buildEnv,
  gradleArgs,
  NETWORK_SECURITY_XML,
  patchGradle,
  patchManifest,
} from '../../../scripts/journeys/build-apk.mjs';

const root = resolve(import.meta.dirname, '../../..');
const mobile = join(root, 'apps/mobile');
const [out, key] = process.argv.slice(2);
if (!out || !key) throw new Error('usage: build-probe-apk.mjs <out directory> <publishable key>');
const env = { ...buildEnv(process.env, key), EXPO_PUBLIC_HEALTH_PROBE: '1' };
const step = (command, args, cwd) => {
  const run = spawnSync(command, args, { stdio: 'inherit', cwd, env });
  if (run.status !== 0) throw new Error(`${command} ${args[0]} failed`);
};

const packageJson = join(mobile, 'package.json');
const original = readFileSync(packageJson);
try {
  step(
    'pnpm',
    ['exec', 'expo', 'prebuild', '--platform', 'android', '--no-install', '--clean'],
    mobile,
  );
} finally {
  writeFileSync(packageJson, original);
}
const gradle = join(mobile, 'android/app/build.gradle');
writeFileSync(gradle, patchGradle(readFileSync(gradle, 'utf8')));
const manifest = join(mobile, 'android/app/src/main/AndroidManifest.xml');
writeFileSync(manifest, patchManifest(readFileSync(manifest, 'utf8')));
const xml = join(mobile, 'android/app/src/main/res/xml');
mkdirSync(xml, { recursive: true });
writeFileSync(join(xml, 'journey_network_security.xml'), NETWORK_SECURITY_XML);
step('./gradlew', gradleArgs('arm64-v8a'), join(mobile, 'android'));
mkdirSync(resolve(out), { recursive: true });
const apk = join(resolve(out), 'fitlog-journeys-arm64-v8a-healthprobe.apk');
copyFileSync(join(mobile, 'android/app/build/outputs/apk/release/app-release.apk'), apk);
const commit = spawnSync('git', ['rev-parse', 'HEAD'], {
  cwd: root,
  encoding: 'utf8',
}).stdout.trim();
process.stdout.write(`built ${apk} sha256 ${sha256(apk)} from ${commit}\n`);
