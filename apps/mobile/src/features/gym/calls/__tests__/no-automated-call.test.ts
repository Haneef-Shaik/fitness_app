import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * G20.app Done-when 2: the calling or chat app opens only on a deliberate tap, and no automated AI call exists (PRD 15.2: the MVP makes
 * no automated AI calls). This is a source scan of everything that ships: the app, its native config, the Edge Functions, the domain
 * package and the migrations. It pins the one place that may build a call or chat link, and that nothing anywhere can place a call.
 */
const ROOT = join(__dirname, '../../../../../../..');
const SHIPPED = [
  'apps/mobile/src',
  'apps/mobile/app.config.ts',
  'apps/mobile/package.json',
  'apps/mobile/plugins',
  'apps/mobile/modules',
  'supabase/functions',
  'supabase/migrations',
  'packages/domain/src',
];
const CONTACT_MODULE = 'apps/mobile/src/features/gym/calls/contact.ts';
/** G15.app: Manage subscription. It opens only an https page of the two app stores (features/pro/__tests__/store-link). */
const STORE_LINK_MODULE = 'apps/mobile/src/features/pro/store-link.ts';

/** Anything that could place a call by itself or through a voice or telephony vendor. */
const PLACES_A_CALL =
  /twilio|exotel|knowlarity|ozonetel|plivo|vonage|nexmo|telnyx|kaleyra|\bsinch\b|\bvapi\b|retellai|retell-sdk|bland\.ai|elevenlabs|livekit|\/v1\/realtime|phone-call|phone-caller|CALL_PHONE|ACTION_CALL\b|action\.CALL\b|RNImmediatePhoneCall|outbound[-_]?call|auto[-_]?dial|robocall|(place|make)[-_]?calls?\b/i;
/** A link that opens a dialler or a chat app. */
const CONTACT_LINK =
  /['"`](tel|telprompt|sms|smsto|whatsapp|viber|facetime(-audio)?|intent):|['"`/.]wa\.me\b|\bt\.me\/|api\.whatsapp\.com/i;
/** A way to hand a link or an intent to another app. */
const OPENS_A_LINK = /\bopenURL\b|sendIntent|startActivityAsync/;

function files(path: string): string[] {
  const full = join(ROOT, path);
  let stats;
  try {
    stats = statSync(full);
  } catch {
    return [];
  }
  if (stats.isFile()) return [path];
  return readdirSync(full).flatMap((name) =>
    name === 'node_modules' || name === '__tests__' || /\.test\.(ts|tsx|mjs)$/.test(name)
      ? []
      : files(join(path, name)),
  );
}
const sources = SHIPPED.flatMap(files).filter((f) =>
  /\.(ts|tsx|js|mjs|cjs|json|sql|kt|swift|xml)$/.test(f),
);
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const matching = (pattern: RegExp) => sources.filter((file) => pattern.test(read(file)));

describe('no automated call exists anywhere', () => {
  it.each([
    'apps/mobile/src',
    'apps/mobile/app.config.ts',
    'apps/mobile/package.json',
    'supabase/functions',
    'supabase/migrations',
    'packages/domain/src',
  ])('reads files under %s', (path) => {
    expect(files(path).length).toBeGreaterThan(0);
  });

  it('only the contact module and the store page hand a link to another app', () => {
    expect(matching(OPENS_A_LINK)).toEqual([CONTACT_MODULE, STORE_LINK_MODULE]);
  });

  it('scans the shipped sources, not an empty list', () => {
    expect(sources.length).toBeGreaterThan(200);
    expect(sources).toContain(CONTACT_MODULE);
    expect(sources.some((f) => f.startsWith('supabase/migrations/'))).toBe(true);
    expect(sources.some((f) => f.startsWith('supabase/functions/'))).toBe(true);
    expect(relative(ROOT, join(ROOT, CONTACT_MODULE))).toBe(CONTACT_MODULE);
  });

  it('the scan can fail: planted strings are caught', () => {
    for (const planted of [
      "import twilio from 'twilio'",
      'android.permission.CALL_PHONE',
      'await client.placeCall(number)',
      'queue_outbound_call()',
      'android.intent.action.CALL',
      "require('react-native-phone-call')",
      'await makeCall(number)',
      'auto-dial',
    ])
      expect(planted).toMatch(PLACES_A_CALL);
    for (const planted of [
      "openURL('tel:123')",
      '`https://wa.me/${n}`',
      "'https://wa.me' + '/' + n",
      "'whatsapp://send'",
      "'facetime-audio:1'",
    ])
      expect(planted).toMatch(CONTACT_LINK);
  });

  it('nothing shipped names a telephony vendor, a dialling permission or an automated call', () => {
    expect(matching(PLACES_A_CALL)).toEqual([]);
  });

  it('only the contact module builds a call or chat link', () => {
    expect(matching(CONTACT_LINK)).toEqual([CONTACT_MODULE]);
  });

  it('the contact module is used only by the calls screens', () => {
    const users = matching(/(from |require\(|import\()['"]([^'"]*\/)?(calls|\.)\/contact['"]/);
    expect(users).toEqual(['apps/mobile/src/features/gym/calls/ContactActions.tsx']);
  });

  it('the calls feature and its screen reach no function, AI gateway or voice service', () => {
    const calls = sources.filter(
      (f) =>
        f.startsWith('apps/mobile/src/features/gym/calls/') ||
        f === 'apps/mobile/src/features/gym/screens/CallsScreen.tsx',
    );
    expect(calls).toContain('apps/mobile/src/features/gym/screens/CallsScreen.tsx');
    expect(calls.length).toBeGreaterThan(3);
    for (const file of calls) expect(read(file)).not.toMatch(/functions\.invoke|\/ai\b|fetch\(/);
  });
});
