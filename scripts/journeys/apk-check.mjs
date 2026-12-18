import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { APP_ID } from './config.mjs';

// The APK a run installs must be the journey build: its own sidecar (written by build-apk.mjs) must be there, its
// sha256 must match the file, and the package inside the APK itself (read with aapt2) must be the journey app id.
// So `--apk` can never install over the real app (com.fitlog.app) on a shared phone, whatever file is passed.

export const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/** The package name inside an APK, read with the newest aapt2 in the Android SDK. */
export function aaptPackage(apk, env = process.env) {
  const sdk = env.ANDROID_HOME ?? env.ANDROID_SDK_ROOT ?? join(homedir(), 'Library/Android/sdk');
  const tools = join(sdk, 'build-tools');
  const versions = existsSync(tools)
    ? readdirSync(tools).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    : [];
  const aapt2 = versions.length ? join(tools, versions.at(-1), 'aapt2') : null;
  if (!aapt2 || !existsSync(aapt2)) throw new Error(`no aapt2 under ${tools}; set ANDROID_HOME`);
  const run = spawnSync(aapt2, ['dump', 'packagename', apk], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`aapt2 could not read ${apk}`);
  return run.stdout.trim();
}

/** The checked build record for an existing APK; throws unless it is the journey build, unchanged. */
export function checkApk(path, { readPackage = aaptPackage } = {}) {
  const apk = resolve(path);
  if (!existsSync(apk)) throw new Error(`${apk} does not exist`);
  if (!existsSync(`${apk}.json`))
    throw new Error(`${apk} has no ${apk}.json from build-apk.mjs; refusing an unknown APK`);
  const meta = JSON.parse(readFileSync(`${apk}.json`, 'utf8'));
  if (meta.applicationId !== APP_ID) throw new Error(`${apk} is not the journey build`);
  if (meta.sha256 !== sha256(apk)) throw new Error(`${apk} is not the file its .json describes`);
  const inside = readPackage(apk);
  if (inside !== APP_ID) throw new Error(`${apk} holds the package ${inside}, not ${APP_ID}`);
  return { ...meta, apk };
}
