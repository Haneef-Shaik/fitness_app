import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasUpdate, loadAppUpdate, runUpdate, type NativeAppUpdate } from '../app-update';

const mockOptional = jest.fn();
jest.mock('expo', () => ({ requireOptionalNativeModule: (name: string) => mockOptional(name) }));

function fake(overrides: Partial<NativeAppUpdate> = {}) {
  return {
    check: jest.fn(async () => true),
    start: jest.fn(async () => 'cancelled' as const),
    openStore: jest.fn(async () => {}),
    ...overrides,
  };
}
const refuse = () => Promise.reject(new Error('not from Play'));

describe('asking Google Play about a new release', () => {
  it('says whether Play offers one', async () => {
    await expect(hasUpdate(fake())).resolves.toBe(true);
    await expect(hasUpdate(fake({ check: async () => false }))).resolves.toBe(false);
  });

  it('reads any failure as no update: offline, or a copy that did not come from Play', async () => {
    await expect(hasUpdate(fake({ check: refuse }))).resolves.toBe(false);
  });
});

describe('installing it', () => {
  it('leaves the store page alone when the member said no on Play’s own screen', async () => {
    const native = fake();
    await expect(runUpdate(native)).resolves.toBe(true);
    expect(native.openStore).not.toHaveBeenCalled();
  });

  it.each([
    ['could not install it', async () => 'failed' as const],
    ['could not even start', refuse],
  ])('opens the store page when Play %s', async (_when, start) => {
    const native = fake({ start });
    await expect(runUpdate(native)).resolves.toBe(true);
    expect(native.openStore).toHaveBeenCalledTimes(1);
  });

  it('leaves the store page alone when the member has said Later meanwhile', async () => {
    const native = fake({ start: refuse });
    await expect(runUpdate(native, () => false)).resolves.toBe(true);
    expect(native.openStore).not.toHaveBeenCalled();
  });

  it('says so when the store page does not open either', async () => {
    await expect(runUpdate(fake({ start: refuse, openStore: refuse }))).resolves.toBe(false);
  });
});

describe('the native module', () => {
  const root = join(__dirname, '../../../../modules/fitlog-app-update');
  const kotlin = readFileSync(
    join(root, 'android/src/main/java/expo/modules/fitlogappupdate/FitlogAppUpdateModule.kt'),
    'utf8',
  );

  it('is optional, so the web, iOS and older builds simply have none', () => {
    mockOptional.mockReturnValue(null);
    expect(loadAppUpdate()).toBeNull();
    expect(mockOptional).toHaveBeenCalledWith('FitlogAppUpdate');
    expect(kotlin).toContain('Name("FitlogAppUpdate")');
  });

  it('opens the page of the app that is running: the Play build has another id than app.config.ts', () => {
    expect(kotlin).toContain('context.packageName');
    expect(kotlin).not.toMatch(/com\.(fitlog|haneefshaik)/);
  });

  it('pins the Play library to one version', () => {
    const gradle = readFileSync(join(root, 'android/build.gradle'), 'utf8');
    expect(gradle).toMatch(/com\.google\.android\.play:app-update:\d+\.\d+\.\d+"/);
  });
});
