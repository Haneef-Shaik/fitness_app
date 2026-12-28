import { readFileSync, readdirSync } from 'fs';
import { join, relative, sep } from 'path';
import { ROSTER_FIELDS } from '@/features/gym/roster/roster-policy';

/**
 * AP-6, PRD 20.1.1: what the app keeps on the phone is a decided list. A new file that writes to the device, a new gym draft
 * or a gym table in the member's download fails here until someone decides what it may keep.
 */
const SRC = join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '__tests__') return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}
const FILES = sources(SRC).map((path) => ({
  name: relative(SRC, path).split(sep).join('/'),
  text: readFileSync(path, 'utf8'),
}));
const matching = (pattern: RegExp) =>
  FILES.filter((file) => pattern.test(file.text))
    .map((file) => file.name)
    .sort();

const WRITES =
  /\b(saveDraft|mutateDraft|useDraft|setItem|setItemAsync|openDatabaseAsync|writeAsStringAsync|downloadFileAsync|takePictureAsync|saveAsync)(<[^()]*>)?\(|\bcache\.write\(|new File\(|indexedDB\.open|localStorage\./;

/** Every file that writes to the device, and what it keeps there. */
const KEEPS: Record<string, string> = {
  'features/health/settings-store.ts':
    'the weight sync choice, its start date and record ids and revisions, never a weight (AP-10)',
  'data/cache.native.ts': 'the member’s own encrypted file and its key',
  'data/cache.web.ts': 'the same on the web build',
  'data/member-store.ts': 'the store’s draft calls',
  'data/member-session.ts': 'the profile of the account that opened',
  'data/sign-out-copies.ts': 'writes back less than was there',
  'data/phone-copies.ts': 'writes back less than was there (G19.cold)',
  'data/copy-owner.ts': 'account ids whose downloads are on the phone',
  'data/commit-benchmark.ts': 'synthetic records, in measurement builds only',
  'features/food/CustomFoodScreen.tsx': 'typed custom food',
  'features/food/RecipeEditScreen.tsx': 'typed recipe',
  'features/training/programmes/ProgrammeEditScreen.tsx': 'typed programme',
  'features/training/logger/TapBenchmarkScreen.tsx':
    'synthetic records, in measurement builds only',
  'data/useDraft.ts': 'unsaved form input',
  'data/onboarding.ts': 'the unfinished eligibility form',
  'data/gym-card-cache.ts': 'the member’s own gym card',
  'data/gym-linked-cache.ts': 'which gyms the member is linked to',
  'data/gym-checkin-outbox.ts': 'the member’s unsent check-ins',
  'data/gym-outbox.ts': 'staff commands not yet accepted',
  'features/auth/device-store.native.ts': 'the store behind the sign-in records',
  'features/auth/erasure-pending.ts': 'account ids still to be erased here',
  'features/auth/first-run.ts': 'per account admission flags',
  'features/food/CategoriesScreen.tsx': 'meal category names',
  // AI-3. A draft is in the account's own encrypted file; a photo file is in the app's cache folder.
  'features/food/ai/FoodAiDescribeScreen.tsx':
    'meal words typed and not yet accepted, with their resend ids: unsent input, kept at sign-out',
  'features/food/ai/FoodAiHistoryScreen.tsx':
    'nothing: it only removes the review draft of a deleted analysis',
  'features/food/ai/MealCamera.tsx':
    'a camera shot in the cache folder, handed to photo-prepare, which deletes it',
  'features/food/ai/ReviewPanel.tsx':
    'a copy of the server’s analysis, dropped at sign-out with any correction not yet confirmed',
  'features/food/ai/photo-prepare.ts':
    'a meal photo while its screen is open: the original deleted once prepared, the copy when the screen goes; a killed app leaves the file in the cache, which nothing reads',
  'features/food/PortionSheet.tsx': 'typed portion',
  'features/food/QuickAddScreen.tsx': 'typed meal',
  'features/food/TargetsScreen.tsx': 'typed targets',
  'features/gym/freeze/PauseForm.tsx': 'typed freeze request',
  'features/gym/member/MemberEditScreen.tsx': 'typed member changes only (PRD 20.1.1)',
  'features/gym/GymNewScreen.tsx': 'typed new gym',
  'features/gym/plans/PlanForm.tsx': 'typed plan',
  'features/gym/screens/MembershipFormScreen.tsx': 'typed membership choice and renewal note',
  'features/gym/screens/PaymentScreen.tsx': 'typed payment',
  'features/gym/challenges/share-card.ts': 'the share picture in the cache folder',
  'features/gym/import/native-picker.ts': 'reads the picked file',
  'features/gym/roster/roster-store.ts': 'the allow-listed roster',
  // G15.app.
  'features/pro/use-pro.ts':
    'only that a store purchase still needs confirming (one word), never a token, a status or an entitlement',
  'features/progress/use-body-entry.ts': 'typed body entry',
  'features/progress/use-new-goal.ts': 'typed goal',
  'features/progress/native-photo-picker.ts': 'the picked photo, deleted after use',
  'features/progress/native-upright.ts': 'the rotated photo, deleted after use',
  'features/progress/use-device-preference.ts': 'view preferences',
  'features/settings/export-bundle.ts': 'the export, deleted after sharing',
  'features/today/PushOffer.tsx': 'the answer to the message offer',
  'features/today/SearchScreen.tsx': 'the exercise opened from search',
  'features/training/PlatesScreen.tsx': 'owned plates',
  'features/training/history/SessionEditScreen.tsx': 'typed workout edit',
  'features/training/history/session-edit-apply.ts': 'typed workout edit',
  'features/training/library/ExerciseLibraryScreen.tsx': 'the chosen exercise',
  // AP-8: what a home-screen widget draws with the app closed. No gym record.
  'features/widgets/store.ts':
    'one day’s summary of the member’s own workout and protein, removed at sign-out',
  'lib/auth-storage.native.ts': 'the sign-in session',
  'lib/auth-storage.web.ts': 'the sign-in session on the web build',
  'lib/i18n/language-store.ts': 'language choice',
  'states/permission-primer.ts': 'which permission primers were shown',
  'theme/preference-store.ts': 'theme choice',
  'theme/types.ts': 'the shape of the theme preference store',
};

it('writes to the device only from files whose content was decided', () => {
  expect(matching(WRITES)).toEqual(Object.keys(KEEPS).sort());
});

it('downloads no gym table with the member’s own records', () => {
  const loaders = FILES.filter((f) => ['data/api.ts', 'data/food-reads.ts'].includes(f.name));
  expect(loaders).toHaveLength(2);
  const read = loaders.flatMap((f) =>
    [...f.text.matchAll(/(?:\brows|\.from|\.rpc)\(\s*'([a-z0-9_]+)'/g)].map((m) => m[1]!),
  );
  expect(read.length).toBeGreaterThan(5);
  expect(read.filter((name) => /gym|member|payment|receipt|visit|staff|roster/.test(name))).toEqual(
    [],
  );
});

it('keeps in the roster exactly the fields PRD 20.1.1 lists', () => {
  expect([...ROSTER_FIELDS].sort()).toEqual([
    'ageStatus',
    'archived',
    'creditAmountPaise',
    'dueAmountPaise',
    'id',
    'linkState',
    'name',
    'number',
    'revision',
    'status',
    'validThrough',
  ]);
});

it('keeps no gym draft beyond the ones decided', () => {
  const keys = FILES.filter((f) => f.name.startsWith('features/gym/')).flatMap((f) =>
    [...f.text.matchAll(/\buseDraft(?:<[^()]*>)?\(\s*([`'])(.*?)\1/g)].map((m) => m[2]!),
  );
  expect(keys.sort()).toEqual([
    'gym-create',
    'gym:${gym.id}:freeze:${memberId}',
    "gym:${gym.id}:member:${member?.id ?? 'new'}",
    'gym:${gym.id}:membership:${mode}:${memberId}',
    'gym:${gym.id}:payment:${memberId}',
    'gym:${gym.id}:plan',
  ]);
});

it('leaves what a gym form filled from a record out of its draft, wherever that is private', () => {
  const PRIVATE = /\b(phone|email|address|notes):\s*[A-Za-z_][A-Za-z0-9_]*\??\./;
  const offenders = FILES.filter(
    (f) =>
      f.name.startsWith('features/gym/') && /\buseDraft\(/.test(f.text) && PRIVATE.test(f.text),
  )
    .filter((f) => !/\{\s*fromServer:/.test(f.text))
    .map((f) => f.name);
  expect(offenders).toEqual([]);
});

it('keeps no AI meal draft beyond the ones decided', () => {
  const keys = FILES.filter((f) => f.name.startsWith('features/food/ai/')).flatMap((f) =>
    [...f.text.matchAll(/\buseDraft(?:<[^()]*>)?\(\s*([`'])(.*?)\1/g)].map((m) => m[2]!),
  );
  expect(keys.sort()).toEqual(['ai-describe:${date}', 'ai-review:${analysis.id}']);
});
