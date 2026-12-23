import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_ID, JOURNEY_API_URL, PROXY_PORT } from './config.mjs';
import { adbArgs, describeDevice, deviceLabel, parseDevices, parseImeTop } from './device.mjs';

const listing = `List of devices attached
emulator-5580\tdevice product:sdk_gphone64_arm64 model:sdk_gphone64_arm64
R5CT00000\tunauthorized usb:1
abc123\tdevice usb:17825792X product:OP535DL1 model:CPH2381

`;

test('only attached, authorised devices are listed', () => {
  assert.deepEqual(parseDevices(listing), ['emulator-5580', 'abc123']);
  assert.deepEqual(parseDevices('List of devices attached\n\n'), []);
});

test('every adb call names the serial, and only the journey app or the proxy port may be touched', () => {
  assert.deepEqual(adbArgs('abc123', ['install', '-r', '/x.apk']), [
    '-s',
    'abc123',
    'install',
    '-r',
    '/x.apk',
  ]);
  assert.deepEqual(adbArgs('abc123', ['shell', 'am', 'force-stop', APP_ID]).slice(0, 2), [
    '-s',
    'abc123',
  ]);
  assert.deepEqual(
    adbArgs('abc123', ['reverse', `tcp:${PROXY_PORT}`, `tcp:${PROXY_PORT}`]).at(-1),
    `tcp:${PROXY_PORT}`,
  );
  // QA-3.rest: the direct cold-start run reverses the proxy port to the replay's own API port, never to the shared stack.
  assert.deepEqual(
    adbArgs('abc123', ['reverse', `tcp:${PROXY_PORT}`, `tcp:${new URL(JOURNEY_API_URL).port}`]).at(
      -1,
    ),
    `tcp:${new URL(JOURNEY_API_URL).port}`,
  );
  for (const forbidden of [
    ['shell', 'pm', 'clear', 'com.fitlog.app'],
    ['uninstall', 'com.fitlog.app'],
    ['shell', 'am', 'force-stop', 'com.fitlog.app'],
    ['reverse', '--remove-all'],
    ['reverse', '--remove', 'tcp:55321'],
    ['reverse', 'tcp:55321', 'tcp:55321'],
    ['reverse', `tcp:${PROXY_PORT}`, 'tcp:55321'],
    ['reverse', 'tcp:55321', `tcp:${new URL(JOURNEY_API_URL).port}`],
    ['shell', 'pm', 'clear', 'com.other.app'],
    ['shell', 'am', 'start', '-n', 'com.fitlog.app/.MainActivity'],
    ['shell', 'rm', '-rf', '/sdcard'],
    // Bypasses the security review found in the first guard: another verb, shell metacharacters, settings.
    ['exec-out', 'pm', 'clear', 'com.fitlog.app'],
    ['shell', 'cat', '/proc/meminfo; pm clear com.fitlog.app'],
    ['shell', 'pm', 'clear', 'com.fitlog.app;'],
    ['shell', 'pm', 'clear', "'com.fitlog.app'"],
    ['shell', 'pm', 'clear', `${APP_ID};pm clear com.fitlog.app`],
    ['shell', 'getprop', 'ro.x;pm clear com.fitlog.app'],
    ['shell', 'settings', 'put', 'global', 'airplane_mode_on', '1'],
    ['shell', 'input', 'keyevent', 'KEYCODE_HOME'],
    ['shell', 'pm', 'reset-permissions'],
    ['shell', 'am', 'kill-all'],
    ['shell', 'cmd', 'wifi', 'set-wifi-enabled', 'disabled'],
    ['install-multiple', 'x.apk'],
    ['push', 'a', '/sdcard/a'],
    ['install', '-r', '/tmp/a b.apk'],
    ['install', '-r', '/tmp/x.apk;rm'],
    ['uninstall', 'com.fitlog.app'],
    // QA-3: the view-tree dump and the timed start are each one exact call and nothing else.
    ['exec-out', 'uiautomator', 'dump', '/sdcard/x.xml'],
    ['exec-out', 'uiautomator', 'dump', '/dev/tty', '--compressed'],
    ['exec-out', 'uiautomator', 'dump', '/dev/tty; pm clear com.fitlog.app'],
    ['shell', 'uiautomator', 'dump', '/dev/tty'],
    ['exec-out', 'uiautomator', 'runtest', '/dev/tty'],
    ['exec-out', 'pm', 'list', 'packages'],
    ['exec-out', 'uiautomator', 'dump', '--windows'],
    ['exec-out', 'uiautomator', 'dump', '--windows', '/sdcard/x'],
    ['exec-out', 'uiautomator', 'dump', '/dev/tty', '--windows'],
    ['shell', 'dumpsys', 'window', 'windows'],
    ['shell', 'dumpsys', 'package', 'com.fitlog.app'],
    ['shell', 'dumpsys', 'window; pm clear com.fitlog.app'],
    ['exec-out', 'screencap', '/sdcard/x.png'],
    ['exec-out', 'screencap', '-p', '/sdcard/x.png'],
    ['shell', 'screencap', '-p'],
    ['exec-out', 'screenrecord', '/sdcard/x.mp4'],
    [
      'shell',
      'am',
      'start',
      '-W',
      '-n',
      `${APP_ID}/com.fitlog.app.MainActivity`,
      ';',
      'pm',
      'clear',
      'com.fitlog.app',
    ],
    ['shell', 'am', 'start', '-S', '-n', `${APP_ID}/com.fitlog.app.MainActivity`],
    ['shell', 'am', 'start', '-W', '-n', 'com.fitlog.app/com.fitlog.app.MainActivity'],
    ['shell', 'am', 'start', '-W', '-n', `${APP_ID}/com.fitlog.app.OtherActivity`],
    ['shell', 'am', 'start', '-W', `${APP_ID}/com.fitlog.app.MainActivity`],
  ])
    assert.throws(() => adbArgs('abc123', forbidden), /refus/, forbidden.join(' '));
  assert.deepEqual(
    adbArgs('abc123', ['shell', 'getprop', 'ro.product.model']).at(-1),
    'ro.product.model',
  );
  assert.deepEqual(adbArgs('abc123', ['shell', 'pm', 'clear', APP_ID]).at(-1), APP_ID);
  assert.equal(adbArgs('abc123', ['uninstall', APP_ID]).at(-1), APP_ID);
  assert.equal(adbArgs('abc123', ['shell', 'cat', '/proc/meminfo']).length, 5);
  assert.deepEqual(adbArgs('abc123', ['reverse', '--remove', `tcp:${PROXY_PORT}`]).length, 5);
  assert.equal(
    adbArgs('abc123', ['exec-out', 'uiautomator', 'dump', '/dev/tty']).at(-1),
    '/dev/tty',
  );
  assert.equal(
    adbArgs('abc123', ['shell', 'am', 'start', '-W', '-n', `${APP_ID}/com.fitlog.app.MainActivity`])
      .length,
    8,
  );
  assert.equal(
    adbArgs('abc123', ['exec-out', 'uiautomator', 'dump', '--windows', '/dev/tty']).at(-2),
    '--windows',
  );
  assert.equal(adbArgs('abc123', ['exec-out', 'screencap', '-p']).at(-1), '-p');
  assert.throws(() => adbArgs('', ['devices']), /serial/);
  assert.throws(() => adbArgs('a b', ['devices']), /serial/);
});

test('a device is described from its properties, and a phone is labelled by model, never by serial', () => {
  const props = {
    'ro.product.model': 'CPH2381',
    'ro.product.brand': 'OnePlus',
    'ro.build.version.release': '14',
    'ro.build.version.sdk': '34',
    'ro.product.cpu.abi': 'arm64-v8a',
    'ro.kernel.qemu': '',
  };
  const phone = describeDevice('abc123', props, 5_520_144);
  assert.deepEqual(phone, {
    kind: 'phone',
    model: 'CPH2381',
    brand: 'OnePlus',
    android: '14',
    sdk: 34,
    abi: 'arm64-v8a',
    ramGb: 5.3,
  });
  assert.equal(deviceLabel(phone), 'phone-CPH2381-android14');
  const emulator = describeDevice(
    'emulator-5580',
    { ...props, 'ro.kernel.qemu': '1', 'ro.product.model': 'sdk_gphone64_arm64' },
    4_000_000,
  );
  assert.equal(emulator.kind, 'emulator');
  assert.equal(deviceLabel(emulator), 'emulator-sdk_gphone64_arm64-android14');
  assert.ok(!JSON.stringify(phone).includes('abc123'));
});

test('a timed cold start is allowed for the suite app and its launch activity only', () => {
  const start = ['shell', 'am', 'start', '-W', '-n', `${APP_ID}/com.fitlog.app.MainActivity`];
  assert.deepEqual(adbArgs('s1', start), ['-s', 's1', ...start]);
  for (const bad of [
    ['shell', 'am', 'start', '-W', '-n', 'com.fitlog.app/com.fitlog.app.MainActivity'],
    ['shell', 'am', 'start', '-W', '-n', 'com.fitlog.app.bench/com.fitlog.app.MainActivity'],
    ['shell', 'am', 'start', '-W', '-n', `${APP_ID}/com.fitlog.app.MainActivity; pm clear x`],
    ['shell', 'am', 'start', '-n', `${APP_ID}/com.fitlog.app.MainActivity`],
    ['shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW'],
  ])
    assert.throws(() => adbArgs('s1', bad), /refusing/);
});

test('a tap is allowed at a point on the screen and nothing else of `input` (QA-3.cold, the first tab tap)', () => {
  const tap = ['shell', 'input', 'tap', '160', '2244'];
  assert.deepEqual(adbArgs('s1', tap), ['-s', 's1', ...tap]);
  for (const bad of [
    ['shell', 'input', 'tap', '160'],
    ['shell', 'input', 'tap', '160', '2244', '1'],
    ['shell', 'input', 'tap', '-1', '2244'],
    ['shell', 'input', 'tap', '160; pm clear x', '2244'],
    ['shell', 'input', 'tap', '12345', '2244'],
    ['shell', 'input', 'text', 'x'],
    ['shell', 'input', 'keyevent', '26'],
    ['shell', 'input', 'swipe', '1', '2', '3', '4'],
    ['shell', 'input', 'swipe', '100', '200'],
    ['shell', 'input', 'keyevent', '26', '27'],
  ])
    assert.throws(() => adbArgs('s1', bad), /refusing/);
});

test('the keyboard top is read from the window manager inset, only while it is shown', () => {
  const shown =
    '  InsetsSource id=3 type=ime frame=[0,1428][1080,2412] visibleFrame=[0,1428][1080,2412] visible=true flags=\n';
  const hidden =
    '  InsetsSource id=3 type=ime frame=[0,0][0,0] visibleFrame=[0,2280][1080,2412] visible=false flags=\n';
  assert.equal(parseImeTop(`x\n${shown}`), 1428);
  assert.equal(parseImeTop(hidden), null);
  assert.equal(parseImeTop('nothing here'), null);
  assert.equal(parseImeTop(`${hidden}${shown}`), 1428);
});

test('G19.app: the gym card link, the poster text, Back, and a read of the app log are allowed in their exact shapes only', () => {
  const gym = '0b6f7d52-3a8e-4f43-9c1d-2f6a1b9e8c40';
  const good = [
    [
      'shell',
      'am',
      'start',
      '-W',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      `fitlog://gym/${gym}/card`,
      '-n',
      `${APP_ID}/com.fitlog.app.MainActivity`,
    ],
    ['shell', 'input', 'text', `FLP1.${gym}.1.${'a'.repeat(32)}`],
    ['shell', 'input', 'keyevent', '4'],
    ['logcat', '-d', '-v', 'epoch', 'ReactNativeJS:I', '*:S'],
    ['logcat', '-d', '-v', 'epoch', 'ActivityTaskManager:I', 'ReactNativeJS:I', '*:S'],
  ];
  for (const args of good) assert.deepEqual(adbArgs('s1', args), ['-s', 's1', ...args]);
  const bad = [
    [
      'shell',
      'am',
      'start',
      '-W',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      'fitlog://gym/x/card',
      '-n',
      `${APP_ID}/com.fitlog.app.MainActivity`,
    ],
    [
      'shell',
      'am',
      'start',
      '-W',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      `fitlog://gym/${gym}/card`,
      '-n',
      'com.fitlog.app/com.fitlog.app.MainActivity',
    ],
    [
      'shell',
      'am',
      'start',
      '-W',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      `fitlog://gym/${gym}/card; pm clear x`,
      '-n',
      `${APP_ID}/com.fitlog.app.MainActivity`,
    ],
    ['shell', 'input', 'text', `FLP1.${gym}.1.${'a'.repeat(32)}; pm clear x`],
    ['shell', 'input', 'text', 'hello world'],
    ['shell', 'input', 'keyevent', '3'],
    ['shell', 'input', 'keyevent', '4', '5'],
    ['logcat', '-d', '-v', 'epoch', 'ReactNativeJS:I'],
    ['logcat', '-d', '-v', 'epoch', 'ActivityTaskManager:I', '*:S'],
    ['logcat', '-c'],
    ['logcat', '-d'],
    ['logcat', '-d', '-v', 'epoch', '*:V'],
  ];
  for (const args of bad) assert.throws(() => adbArgs('s1', args), /refusing/, args.join(' '));
});

test('AP-6: airplane mode is read, turned on and turned off in these exact shapes only', () => {
  const base = ['shell', 'cmd', 'connectivity', 'airplane-mode'];
  for (const allowed of [base, [...base, 'enable'], [...base, 'disable']])
    assert.deepEqual(adbArgs('abc123', allowed).slice(2), allowed);
  for (const forbidden of [
    [...base, 'toggle'],
    [...base, 'enable;', 'reboot'],
    [...base, 'enable', 'x'],
    ['shell', 'cmd', 'connectivity', 'airplane-mode;reboot'],
    ['shell', 'cmd', 'wifi', 'set-wifi-enabled', 'disabled'],
    ['shell', 'svc', 'data', 'disable'],
  ])
    assert.throws(() => adbArgs('abc123', forbidden), /refusing adb/);
});
