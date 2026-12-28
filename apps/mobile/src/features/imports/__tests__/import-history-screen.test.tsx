/** AP-5: each supported export is picked, previewed (units, time zone, duplicates) and saved only when the member says. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  exerciseSchema,
  type Exercise,
  type HistoryImport,
  type ImportPreview,
  type ImportState,
} from '@fitlog/domain';
import { memberFixture, uuid } from '@/features/settings/__tests__/settings-fixtures';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ImportHistoryScreen } from '../ImportHistoryScreen';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, canGoBack: () => true }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

let mockFile = { name: '', bytes: new Uint8Array() };
jest.mock('@/features/gym/import/native-picker', () => ({
  nativePicker: {
    pick: async () => (mockFile.name ? { uri: 'content://file', name: mockFile.name } : null),
    open: () => ({
      exists: true,
      size: mockFile.bytes.length,
      bytes: async () => mockFile.bytes,
      delete: () => {},
    }),
    isTemporary: () => false,
  },
}));
const mockImport = jest.fn();
jest.mock('@/data/api', () => ({
  importHistory: (...args: unknown[]) => mockImport(...args),
}));

const bench: Exercise = exerciseSchema.parse({
  id: uuid(1),
  version: 1,
  name: 'Barbell bench press',
  type: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'barbell',
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  instructions: '',
  aliases: [],
  ownerId: null,
  archived: false,
});
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));
const member = (over: Parameters<typeof memberFixture>[0] = {}) => {
  const base = memberFixture(over);
  return { ...base, data: { ...base.data, exercises: [bench] } };
};

const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(join(__dirname, '../../../../../../packages/domain/fixtures/imports', name)),
  );

type Say = (key: string, index: number) => Partial<ImportPreview['items'][number]>;
const answer =
  (say: Say = () => ({})) =>
  async (request: HistoryImport): Promise<ImportPreview> => {
    const keys = [...request.workouts, ...request.meals].map((i) => i.key);
    return {
      items: keys.map((key, i) => ({
        key,
        state: 'new' as ImportState,
        revision: null,
        current: null,
        ...say(key, i),
      })),
      created: keys.length,
      replaced: 0,
      skipped: 0,
      exercisesCreated: request.exercises.filter((e) => e.create).length,
    };
  };
const sent = (call: number) => mockImport.mock.calls[call]![0] as HistoryImport;

beforeEach(() => {
  mockMember = member();
  mockImport.mockReset().mockImplementation(answer());
  mockPush.mockReset();
  mockFile = { name: '', bytes: new Uint8Array() };
});

const press = async (name: string | RegExp, role: 'button' | 'radio' | 'checkbox' = 'button') =>
  act(async () => fireEvent.press(screen.getByRole(role, { name })));
const pick = async (name: string) => {
  mockFile = { name, bytes: fixture(name) };
  await renderKit(<ImportHistoryScreen />);
  await press('Choose a file');
};
const check = () => press('Check against my history');

it('names the columns of a food file only when asked', async () => {
  await renderKit(<ImportHistoryScreen />);
  expect(screen.queryByText(/consumed_at/)).toBeNull();
  await press('Which columns does a food file need?');
  expect(
    screen.getByText(
      'A food CSV needs the columns consumed_at, timezone, meal_name, food_name, quantity, unit and at least one of kcal, protein_g, carbs_g, fat_g, fibre_g.',
    ),
  ).toBeOnTheScreen();
});
const commit = () => press(/^Import \d+$/);

describe.each([
  ['fitnotes.csv', 'FitNotes', 'fitnotes'],
  ['strong-ios.csv', 'Strong', 'strong'],
  ['hevy.csv', 'Hevy', 'hevy'],
])('%s', (file, label, source) => {
  it('shows units, time zone and the preview before anything is saved, then saves what is ticked', async () => {
    await pick(file);
    expect(screen.getByText(`${label} export · ${file}`)).toBeOnTheScreen();
    expect(screen.getByText('Units')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Asia/Kolkata')).toBeOnTheScreen();
    expect(screen.getByText('Nothing is saved yet.')).toBeOnTheScreen();
    expect(mockImport).not.toHaveBeenCalled();

    await check();
    expect(mockImport).toHaveBeenCalledTimes(1);
    expect(mockImport.mock.calls[0]![1]).toBe(false);
    expect(sent(0).source).toBe(source);
    expect(sent(0).workouts.every((w) => w.timezone === 'Asia/Kolkata')).toBe(true);
    expect(screen.getByText(/^New: \d+ · Same time: 0/)).toBeOnTheScreen();

    await commit();
    expect(mockImport.mock.calls[1]![1]).toBe(true);
    expect(sent(1).workouts.length).toBe(sent(0).workouts.length);
    expect(screen.getByText('Your history is here')).toBeOnTheScreen();
    expect(mockMember.store.onlineWrite).toHaveBeenCalledTimes(1);
    await press('See my workouts');
    expect(mockPush).toHaveBeenCalledWith('/history');
  });

  it('shows a workout that is already imported before saving, and does not offer it', async () => {
    mockImport.mockImplementation(answer(() => ({ state: 'same', revision: 1 })));
    await pick(file);
    await check();
    const count = sent(0).workouts.length;
    expect(
      screen.getByText(`New: 0 · Same time: 0 · Changed: 0 · Already in: ${count} · Deleted: 0`),
    ).toBeOnTheScreen();
    expect(screen.getAllByText('Already imported')).toHaveLength(count);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('shows a workout at the same time as one logged here before saving, unticked', async () => {
    mockImport.mockImplementation(answer(() => ({ state: 'overlap' })));
    await pick(file);
    await check();
    const count = sent(0).workouts.length;
    expect(
      screen.getByText(`New: 0 · Same time: ${count} · Changed: 0 · Already in: 0 · Deleted: 0`),
    ).toBeOnTheScreen();
    const boxes = screen.getAllByRole('checkbox', { name: /Another record at the same time/ });
    expect(boxes).toHaveLength(count);
    boxes.forEach((box) => expect(box).not.toBeChecked());
    expect(mockImport.mock.calls.every(([, apply]) => apply === false)).toBe(true);
  });
});

it('previews a food CSV with each row’s own units and time zone, and saves it', async () => {
  await pick('food.csv');
  expect(screen.getByText('Food CSV export · food.csv')).toBeOnTheScreen();
  expect(screen.getByText('Each row of the file states its own time zone.')).toBeOnTheScreen();
  expect(screen.queryByText('Exercises')).toBeNull();
  await check();
  expect(sent(0).source).toBe('food_csv');
  expect(sent(0).meals[0]).toMatchObject({ unit: 'piece', timezone: 'Asia/Kolkata' });
  expect(screen.getAllByText(/3 piece/).length).toBeGreaterThan(0);
  await commit();
  await press('See my food');
  expect(mockPush).toHaveBeenCalledWith('/food');
});

it('asks for the weight unit the file does not state, and converts by the answer', async () => {
  await pick('strong-ios.csv');
  expect(
    screen.getByText('The file does not say which weight unit it uses. Which is it?'),
  ).toBeOnTheScreen();
  await press('lb', 'radio');
  await check();
  const loads = sent(0).workouts.flatMap((w) =>
    w.exercises.flatMap((e) => e.sets.map((s) => s.loadKg)),
  );
  expect(loads).toContain(18.143695);
});

it('says so when the file states its unit, with no choice to make', async () => {
  await pick('fitnotes.csv');
  expect(screen.getByText('Weights are in kg, as the file says.')).toBeOnTheScreen();
  expect(screen.queryByRole('radio', { name: 'lb' })).toBeNull();
});

it('refuses a time zone that does not exist before asking the server', async () => {
  await pick('hevy.csv');
  await act(async () =>
    fireEvent.changeText(screen.getByDisplayValue('Asia/Kolkata'), 'Mars/Olympus'),
  );
  await check();
  expect(mockImport).not.toHaveBeenCalled();
  expect(screen.getByText('Enter a time zone like Asia/Kolkata.')).toBeOnTheScreen();
});

it('names each exercise’s fate, and leaves out the ones the member says', async () => {
  await pick('fitnotes.csv');
  await press(/^Flat Barbell Bench Press, New exercise/);
  await press('Barbell bench press', 'radio');
  expect(
    screen.getByRole('button', { name: /^Flat Barbell Bench Press, Saved as Barbell bench press/ }),
  ).toBeOnTheScreen();
  await press(/^Running \(Outdoor\), New exercise/);
  await press('Leave it out', 'radio');
  await check();
  const refs = sent(0).exercises.map((e) => e.ref);
  expect(refs).not.toContain('Running (Outdoor)');
  expect(sent(0).exercises.find((e) => e.ref === 'Flat Barbell Bench Press')).toEqual({
    ref: 'Flat Barbell Bench Press',
    exerciseId: bench.id,
    create: null,
  });
});

it('shows duplicates: already imported cannot be ticked, a change is off until chosen and carries its revision', async () => {
  const states: Partial<ImportPreview['items'][number]>[] = [
    { state: 'same', revision: 1 },
    {
      state: 'changed',
      revision: 4,
      current: {
        sets: [{ name: 'Bench', reps: 3, loadKg: 55, durationSeconds: null, distanceMetres: null }],
        meal: null,
      },
    },
    { state: 'overlap' },
    { state: 'deleted', revision: 2 },
  ];
  mockImport.mockImplementation(answer((_key, i) => states[i] ?? {}));
  const rows = ['Idli', 'Sambar', 'Dosa', 'Vada', 'Upma'].map(
    (food, i) => `2026-11-0${i + 2} 08:30,Asia/Kolkata,Breakfast,${food},3,piece,210`,
  );
  mockFile = {
    name: 'food.csv',
    bytes: new TextEncoder().encode(
      ['consumed_at,timezone,meal_name,food_name,quantity,unit,kcal', ...rows].join('\n'),
    ),
  };
  await renderKit(<ImportHistoryScreen />);
  await press('Choose a file');
  await check();
  expect(
    screen.getByText('New: 1 · Same time: 1 · Changed: 1 · Already in: 1 · Deleted: 1'),
  ).toBeOnTheScreen();
  expect(screen.getByText(/^Saved now: Bench: 55 kg × 3/)).toBeOnTheScreen();
  // Labels, not nodes: a failing comparison of rendered nodes is too large for Jest to print.
  const labels: string[] = screen
    .getAllByRole('checkbox')
    .map((box) => box.props.accessibilityLabel);
  expect(labels).toHaveLength(3);
  expect(labels.filter((label) => /Already imported|You deleted/.test(label))).toEqual([]);
  const changed = screen.getByRole('checkbox', { name: /Changed since you imported it/ });
  expect(changed).not.toBeChecked();
  expect(
    screen.getByRole('checkbox', { name: /Another record at the same time/ }),
  ).not.toBeChecked();
  await act(async () => fireEvent.press(changed));
  await commit();
  const meals = sent(1).meals;
  expect(meals.filter((m) => m.replaceRevision !== null).map((m) => m.replaceRevision)).toEqual([
    4,
  ]);
  // The one the member ticked and the new one; not the overlap, the imported one or the deleted one.
  expect(meals.map((m) => m.label)).toEqual(['Sambar', 'Upma']);
});

it('drops the check when the member goes back to the choices, and checks what they chose next', async () => {
  await pick('strong-ios.csv');
  await check();
  await press('Change the choices');
  expect(screen.queryByRole('button', { name: /^Import \d+$/ })).toBeNull();
  await press('lb', 'radio');
  await check();
  expect(mockImport).toHaveBeenCalledTimes(2);
  expect(sent(1).workouts[0]!.exercises[0]!.sets[0]!.loadKg).not.toBe(
    sent(0).workouts[0]!.exercises[0]!.sets[0]!.loadKg,
  );
  expect(mockImport.mock.calls.every(([, apply]) => apply === false)).toBe(true);
});

it('lists the rows it will not import, by row number', async () => {
  mockFile = {
    name: 'fitnotes.csv',
    bytes: new TextEncoder().encode(
      'Date,Exercise,Category,Weight (kgs),Reps\nsoon,Curl,Arms,10,5\n2026-11-02,Curl,Arms,10,5\n',
    ),
  };
  await renderKit(<ImportHistoryScreen />);
  await press('Choose a file');
  expect(screen.getByText('Rows that will not be imported: 1')).toBeOnTheScreen();
  expect(screen.getByText('Row 2: the date can’t be read')).toBeOnTheScreen();
});

it.each([
  [
    'a gym member list',
    'name,phone\nAsha,98765\n',
    'This isn’t a FitNotes, Strong, Hevy or food CSV export.',
  ],
  ['an empty export', 'Date,Exercise,Category,Reps\n', 'The file is empty.'],
])('explains %s and sends nothing', async (_what, text, message) => {
  mockFile = { name: 'x.csv', bytes: new TextEncoder().encode(text) };
  await renderKit(<ImportHistoryScreen />);
  await press('Choose a file');
  expect(screen.getByText(message)).toBeOnTheScreen();
  expect(mockImport).not.toHaveBeenCalled();
});

it('keeps the choices and says nothing was saved when the check is offline', async () => {
  mockImport.mockRejectedValue(new TypeError('Network request failed'));
  await pick('hevy.csv');
  await check();
  expect(
    screen.getByText(
      'You’re offline, so nothing was checked or saved. Try again when you’re connected.',
    ),
  ).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Check against my history' })).toBeOnTheScreen();
});

it.each([
  [{ code: '40001', message: 'changed' }, 'Something changed since the check. Check again.'],
  [{ code: '22023', message: 'Invalid import' }, 'This file was refused and nothing was saved.'],
  [
    new TypeError('Network request failed'),
    'The connection dropped while saving. Check again: anything already saved shows as imported.',
  ],
])('after a failed save (%o) asks for a fresh check', async (error, message) => {
  mockImport.mockImplementationOnce(answer()).mockRejectedValueOnce(error);
  await pick('hevy.csv');
  await check();
  await commit();
  expect(screen.getByText(message)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /^Import \d+$/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Check against my history' })).toBeOnTheScreen();
});

const csv = (name: string, lines: readonly string[]) => {
  mockFile = { name, bytes: new TextEncoder().encode(lines.join('\n')) };
};
const open = async () => {
  await renderKit(<ImportHistoryScreen />);
  await press('Choose a file');
};
const meals = (count: number) =>
  csv('food.csv', [
    'consumed_at,timezone,meal_name,food_name,quantity,unit,kcal',
    ...Array.from(
      { length: count },
      (_, i) => `2026-11-02 08:30,Asia/Kolkata,Breakfast,Food ${i},1,piece,100`,
    ),
  ]);

it('saves a large selection in several requests and adds up what each did', async () => {
  meals(401);
  await open();
  await check();
  await commit();
  const saves = mockImport.mock.calls.filter(([, apply]) => apply === true);
  expect(saves.map(([request]) => (request as HistoryImport).meals.length)).toEqual([400, 1]);
  expect(screen.getByText('401')).toBeOnTheScreen();
});

it('says to check again when a later request of a save fails, since the earlier ones are saved', async () => {
  meals(401);
  mockImport
    .mockImplementationOnce(answer())
    .mockImplementationOnce(answer())
    .mockRejectedValueOnce({ code: '22023', message: 'Invalid import' });
  await open();
  await check();
  await commit();
  expect(
    screen.getByText('That didn’t work. Check again: anything already saved shows as imported.'),
  ).toBeOnTheScreen();
  expect(mockMember.store.onlineWrite).toHaveBeenCalledTimes(1);
});

it('discards a check that answers after the member has changed a choice', async () => {
  let answerLate!: () => void;
  mockImport.mockImplementationOnce(
    (request: HistoryImport) =>
      new Promise((resolve) => {
        answerLate = () => void answer()(request).then(resolve);
      }),
  );
  await pick('strong-ios.csv');
  await check();
  await press('lb', 'radio');
  await act(async () => answerLate());
  expect(screen.queryByRole('button', { name: /^Import \d+$/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Check against my history' })).toBeOnTheScreen();
});

it('asks for the distance unit a file does not state, and reads the times in the zone chosen', async () => {
  csv('strong.csv', [
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds',
    '2026-11-02 18:04:11,Cardio,30m,Rowing,1,,,2,600',
  ]);
  await open();
  expect(
    screen.getByText('The file does not say which distance unit it uses. Which is it?'),
  ).toBeOnTheScreen();
  await press('m', 'radio');
  await act(async () => fireEvent.changeText(screen.getByDisplayValue('Asia/Kolkata'), 'UTC'));
  await check();
  const [workout] = sent(0).workouts;
  expect(workout!.exercises[0]!.sets[0]!.distanceMetres).toBe(2);
  expect([workout!.timezone, workout!.startedAt]).toEqual(['UTC', '2026-11-02T18:04:11.000Z']);
});
