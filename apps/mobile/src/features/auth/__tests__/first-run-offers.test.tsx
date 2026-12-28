import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { localDateAt } from '@fitlog/domain';
import { formatCount, setCurrentLocale, t, tf } from '@/lib/i18n';
import { FirstRunOffers, NAVIGATOR_SETTLE_MS } from '../FirstRunOffers';
import { STARTERS } from '@/features/training/programmes/starters';
import { createFirstRun } from '../first-run';
import { OWNER, memoryStore, renderThemed, settle } from './support';

const mockSend = jest.fn();
const mockPush = jest.fn();
const mockSnapshot = jest.fn();
const mockDevice = memoryStore();
const mockStore = {
  onlineWrite: jest.fn(async (work: () => Promise<void>) => work()),
  saveProgramme: jest.fn(async (..._args: unknown[]) => {}),
  sync: jest.fn(),
  getSnapshot: () => ({
    data: { programmes: mockStore.saveProgramme.mock.calls.map(([programme]) => programme) },
  }),
};
const mockSync: { lastLoadedAt: string | null; offline: boolean } = {
  lastLoadedAt: '2026-12-25T00:00:00Z',
  offline: false,
};
const mockData: { exercises: unknown[]; programmes: unknown[] } = { exercises: [], programmes: [] };

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  supabase: null,
  requireBackend: () => ({}),
}));
let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '0')}`,
}));
// The root navigator's state has a `key` once it is mounted; before that a push is lost (seen on the device).
const mockRoot = {
  state: { key: 'root' } as { key: string } | undefined,
  listeners: new Set<() => void>(),
  set(next: { key: string } | undefined) {
    mockRoot.state = next;
    mockRoot.listeners.forEach((listener) => listener());
  },
};
jest.mock('expo-router', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({ push: mockPush }),
    useRootNavigationState: () =>
      useSyncExternalStore(
        (listener) => {
          mockRoot.listeners.add(listener);
          return () => mockRoot.listeners.delete(listener);
        },
        () => mockRoot.state,
      ),
  };
});
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    profile: {
      id: '00000000-0000-4000-8000-000000000001',
      displayName: 'Arjun',
      timezone: 'Asia/Kolkata',
    },
    store: mockStore,
    data: mockData,
    authPaused: false,
    error: null,
    ...mockSync,
  }),
}));
const mockSchedule = jest.fn();
jest.mock('@/data/api', () => ({
  sendOperation: (...args: unknown[]) => mockSend(...args),
  scheduleProgramme: (...args: unknown[]) => mockSchedule(...args),
}));
jest.mock('../onboarding-api', () => ({
  loadAccountSnapshot: (...args: unknown[]) => mockSnapshot(...args),
}));
jest.mock('../session-actions', () => {
  const { createFirstRun: make } =
    jest.requireActual<typeof import('../first-run')>('../first-run');
  return {
    firstRun: make({
      getItem: (key: string) => mockDevice.getItem(key),
      setItem: (key: string, value: string) => mockDevice.setItem(key, value),
      removeItem: (key: string) => mockDevice.removeItem(key),
    }),
  };
});

const firstRun = createFirstRun(mockDevice);
const answers = {
  answers: { body: { heightCm: 175, activity: 'moderate' }, goal: { goal: 'muscle' } },
  displayName: 'Arjun',
  dateOfBirth: '1990-01-01',
};

beforeEach(() => {
  mockRoot.set({ key: 'root' });
  setCurrentLocale('en');
  mockDevice.kept.clear();
  mockUuid = 0;
  mockData.exercises = [];
  mockSync.lastLoadedAt = '2026-12-25T00:00:00Z';
  mockSync.offline = false;
  mockStore.saveProgramme.mockClear();
  mockSchedule.mockReset().mockResolvedValue(undefined);
  mockSend.mockResolvedValue({});
  mockSnapshot.mockResolvedValue(answers);
});
afterEach(() => setCurrentLocale(undefined));

async function open(options: { estimatesEnabled?: boolean } = {}) {
  await renderThemed(
    <FirstRunOffers {...options}>
      <Text>The app</Text>
    </FirstRunOffers>,
  );
  await settle();
}
const afterSettle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, NAVIGATOR_SETTLE_MS + 100));
  });
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const type = (label: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);

describe('where the first run resumes after a kill', () => {
  it('an account with no marker goes straight to the app', async () => {
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it.each([
    ['targets', true, 'authTargetsTitle'],
    // Without an estimate the target review is four empty numbers, so it is not shown (Settings has the same form).
    ['targets', false, 'authPlanTitle'],
    ['plan', false, 'authPlanTitle'],
  ] as const)(
    'a marker at %s, estimates %s, opens that offer',
    async (step, estimatesEnabled, title) => {
      await mockDevice.setItem(`fitlog.firstrun.${OWNER}`, step);
      await open({ estimatesEnabled });
      expect(screen.getByText(t(title))).toBeTruthy();
      expect(screen.queryByText('The app')).toBeNull();
    },
  );

  it('the done screen greets the member by name, and Open Today finishes the first run for good', async () => {
    await mockDevice.setItem(`fitlog.firstrun.${OWNER}`, 'done');
    await open();
    expect(screen.getByText(tf('authDoneTitle', { name: 'Arjun' }))).toBeTruthy();
    press(t('authDoneAction'));
    await settle();
    expect(screen.getByText('The app')).toBeTruthy();
    expect(await firstRun.current(OWNER)).toBe('finished');
  });
});

describe('A-08 target review, typed by hand', () => {
  beforeEach(() => firstRun.begin(OWNER));

  it('saves typed values as a manual target.save command and moves on to the plan', async () => {
    await open({ estimatesEnabled: true });
    type(t('calories'), '2200');
    type(t('protein'), '140');
    press(t('authTargetsSave'));
    await settle();
    expect(mockSend).toHaveBeenCalledTimes(1);
    const operation = mockSend.mock.calls[0]?.[0] as {
      kind: string;
      payload: { target: Record<string, unknown> };
    };
    expect(operation.kind).toBe('target.save');
    expect(operation.payload.target).toMatchObject({
      kcal: 2200,
      protein: 140,
      carbs: null,
      method: 'manual',
    });
    expect(screen.getByText(t('authPlanTitle'))).toBeTruthy();
    expect(await firstRun.current(OWNER)).toBe('plan');
  });

  it('refuses a target with nothing in it and sends nothing', async () => {
    await open({ estimatesEnabled: true });
    press(t('authTargetsSave'));
    await settle();
    expect(screen.getByText(t('authTargetsNeedOne'))).toBeTruthy();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('keeps the form and says so when the target cannot be delivered, then retries with the same operation', async () => {
    mockSend.mockRejectedValueOnce({ message: 'Network request failed' });
    await open({ estimatesEnabled: true });
    type(t('calories'), '2200');
    press(t('authTargetsSave'));
    await settle();
    expect(screen.getByText(t('authErrNetwork'))).toBeTruthy();
    press(t('authTargetsSave'));
    await settle();
    const [first, second] = mockSend.mock.calls.map(([op]) => (op as { id: string }).id);
    expect(second).toBe(first);
    expect(screen.getByText(t('authPlanTitle'))).toBeTruthy();
  });

  it('a changed form after a failed save is a new command with its own ids, not a replay of the old one', async () => {
    mockSend.mockRejectedValueOnce({ message: 'Network request failed' });
    await open({ estimatesEnabled: true });
    type(t('calories'), '2200');
    press(t('authTargetsSave'));
    await settle();
    type(t('calories'), '2300');
    press(t('authTargetsSave'));
    await settle();
    const [first, second] = mockSend.mock.calls.map(
      ([op]) => op as { id: string; payload: { target: { id: string; kcal: number } } },
    );
    expect(second?.id).not.toBe(first?.id);
    expect(second?.payload.target.id).not.toBe(first?.payload.target.id);
    expect(second?.payload.target.kcal).toBe(2300);
  });

  it('manual targets can be skipped: "No food targets for now" sends nothing and moves on', async () => {
    await open({ estimatesEnabled: true });
    press(t('authTargetsSkip'));
    await settle();
    expect(mockSend).not.toHaveBeenCalled();
    expect(screen.getByText(t('authPlanTitle'))).toBeTruthy();
  });
});

describe('A-08 target review with the flag on', () => {
  beforeEach(() => firstRun.begin(OWNER));

  it('manual entry still saves when the answers cannot make an estimate', async () => {
    mockSnapshot.mockResolvedValue({ answers: {}, displayName: 'Arjun', dateOfBirth: null });
    await open({ estimatesEnabled: true });
    expect(screen.queryByText(t('authEstimateTag'))).toBeNull(); // no estimate can be made from nothing
    type(t('calories'), '2000');
    press(t('authTargetsSave'));
    await settle();
    const operation = mockSend.mock.calls[0]?.[0] as {
      payload: { target: { method: string; kcal: number } };
    };
    expect(operation.payload.target).toMatchObject({ kcal: 2000, method: 'manual' });
  });

  it('asks for the equation constant and weight, and says what is missing, while manual entry stays open', async () => {
    await open({ estimatesEnabled: true });
    // In plain words, and nothing chosen for the member: the formula is theirs to pick (PRD 9.3).
    expect(screen.getByText('Which formula should we use?')).toBeTruthy();
    expect(screen.getByLabelText('For men')).not.toBeChecked();
    expect(screen.getByLabelText('For women')).not.toBeChecked();
    expect(screen.getByLabelText(t('authConstantPlus5'))).toBeTruthy();
    expect(screen.getByLabelText(t('authConstantMinus161'))).toBeTruthy();
    expect(screen.queryByText(t('authEstimateTag'))).toBeNull();
    expect(
      screen.getByText(
        tf('authEstimateMissing', {
          missing: `${t('authMissingConstant')}, ${t('authMissingWeight')}`,
        }),
      ),
    ).toBeTruthy();
    type(t('calories'), '1900');
    press(t('authTargetsSave'));
    await settle();
    const operation = mockSend.mock.calls[0]?.[0] as {
      payload: { target: { method: string; kcal: number } };
    };
    expect(operation.payload.target).toMatchObject({ kcal: 1900, method: 'manual' });
  });

  it('shows a labelled estimate once the member picks the constant and gives a weight, and saves it as an estimate', async () => {
    await open({ estimatesEnabled: true });
    press(t('authConstantPlus5'));
    type(t('authWeightKg'), '72.4');
    expect(screen.getByText(t('authEstimateTag'))).toBeTruthy();
    expect(screen.getByText(t('authTargetsEstimateBody'))).toBeTruthy();
    expect(mockSend).not.toHaveBeenCalled(); // nothing is saved until the member approves
    press(t('authLooksGood'));
    await settle();
    const operation = mockSend.mock.calls[0]?.[0] as {
      payload: { target: { method: string; kcal: number } };
    };
    expect(operation.payload.target.method).toBe('estimate');
    expect(operation.payload.target.kcal).toBeGreaterThan(0);
  });

  it('an edited calorie figure is saved as manual, not as the estimate', async () => {
    await open({ estimatesEnabled: true });
    press(t('authConstantMinus161'));
    type(t('authWeightKg'), '60');
    type(t('calories'), '2100');
    press(t('authLooksGood'));
    await settle();
    const operation = mockSend.mock.calls[0]?.[0] as {
      payload: { target: { method: string; kcal: number } };
    };
    expect(operation.payload.target).toMatchObject({ kcal: 2100, method: 'manual' });
  });

  it('explains the method one tap away', async () => {
    await open({ estimatesEnabled: true });
    press(t('authConstantPlus5'));
    type(t('authWeightKg'), '72.4');
    press(t('authHowWorked'));
    expect(screen.getByText(t('authHowWorkedBody'))).toBeTruthy();
  });
});

describe('A-09 starting plan and A-10', () => {
  beforeEach(() => mockDevice.setItem(`fitlog.firstrun.${OWNER}`, 'plan'));

  it('Later goes on to the done screen', async () => {
    await open();
    press(t('authPlanLater'));
    await settle();
    expect(screen.getByText(tf('authDoneTitle', { name: 'Arjun' }))).toBeTruthy();
  });

  it('never exposes the unfilled {name} template to a screen reader (seen on the device)', async () => {
    await open();
    press(t('authPlanLater'));
    await settle();
    expect(screen.queryByLabelText(/\{name\}/)).toBeNull();
    expect(screen.queryByText(/\{name\}/)).toBeNull();
  });

  it('says plainly when ready-made starters are not available, and Build my own opens a new plan once', async () => {
    await open();
    expect(screen.getByText(t('authPlanStarters'))).toBeTruthy();
    press(t('authPlanBuild'));
    await settle();
    expect(mockPush).not.toHaveBeenCalled(); // not in the commit that mounts the app
    await afterSettle();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/programme/new');
    expect(screen.getByText('The app')).toBeTruthy();
    expect(await firstRun.current(OWNER)).toBe('finished');
  });

  it('holds the new-plan push until the root navigator is mounted, then sends it once', async () => {
    mockRoot.set(undefined);
    await open();
    press(t('authPlanBuild'));
    await settle();
    expect(screen.getByText('The app')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    act(() => mockRoot.set({ key: 'root' }));
    await afterSettle();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/programme/new');
  });

  it('offers the starter programmes once the library has their exercises, and adding one finishes the offer', async () => {
    mockData.exercises = STARTERS.flatMap((x) =>
      x.days.flatMap((d) => d.exercises.map((e) => e.exercise)),
    );
    await open();
    expect(screen.queryByText(t('authPlanStarters'))).toBeNull();
    expect(screen.getByText(t('trainStartersTitle'))).toBeTruthy();
    await act(async () => {
      press(screen.getByLabelText(new RegExp(`^${STARTERS[0]!.name}`)).props.accessibilityLabel);
    });
    await act(async () => {
      press(t('authPlanUse'));
    });
    await settle();
    expect(mockStore.saveProgramme).toHaveBeenCalledTimes(1);
    expect(await firstRun.current(OWNER)).toBe('done');
    expect(mockPush).not.toHaveBeenCalled();
  });

  const library = () =>
    STARTERS.flatMap((x) => x.days.flatMap((d) => d.exercises.map((e) => e.exercise)));
  const setup = (experience: string, trainingDays: number, equipment: string[]) =>
    mockSnapshot.mockResolvedValue({
      ...answers,
      answers: { experience: { experience }, schedule: { trainingDays, equipment } },
    });

  it('leads with the starter that fits the answers, and one press adds it', async () => {
    setup('new', 3, ['full_gym']);
    mockData.exercises = library();
    await open();
    expect(screen.getByText(t('authPlanSuggested'))).toBeTruthy();
    expect(screen.getByText(tf('authPlanWhy', { days: formatCount('dayCount', 3) }))).toBeTruthy();
    expect(screen.getByText(t('authPlanOthers'))).toBeTruthy();
    expect(screen.getAllByText(STARTERS[0]!.name)).toHaveLength(1); // not listed a second time
    await act(async () => {
      press(t('authPlanUse'));
    });
    await settle();
    expect(mockStore.saveProgramme).toHaveBeenCalledTimes(1);
    expect(mockStore.saveProgramme.mock.calls[0]?.[0]).toMatchObject({ name: STARTERS[0]!.name });
    expect(await firstRun.current(OWNER)).toBe('done');
  });

  it('puts the chosen plan on the calendar from today, and the last screen says so', async () => {
    setup('new', 3, ['full_gym']);
    mockData.exercises = library();
    await open();
    await act(async () => {
      press(t('authPlanUse'));
    });
    await settle();
    const saved = mockStore.saveProgramme.mock.calls[0]?.[0] as { id: string; version: number };
    expect(mockSchedule).toHaveBeenCalledWith(
      saved.id,
      saved.version,
      localDateAt(new Date(), 'Asia/Kolkata'),
      'Asia/Kolkata',
    );
    expect(screen.getByText(t('authDonePlanned'))).toBeTruthy();
  });

  it('keeps the plan when it cannot be scheduled, and says where to do it', async () => {
    mockSchedule.mockRejectedValue(new Error('Network request failed'));
    setup('new', 3, ['full_gym']);
    mockData.exercises = library();
    await open();
    await act(async () => {
      press(t('authPlanUse'));
    });
    await settle();
    expect(mockStore.saveProgramme).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('authDonePlanKept'))).toBeTruthy();
  });

  it('a server that never answers holds the starters back for a few seconds only', async () => {
    jest.useFakeTimers();
    try {
      mockSnapshot.mockReturnValue(new Promise(() => undefined));
      mockData.exercises = library();
      await renderThemed(
        <FirstRunOffers>
          <Text>The app</Text>
        </FirstRunOffers>,
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(4000);
      });
      expect(screen.getByText(t('trainStartersTitle'))).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('never claims a shorter plan fills every day the member can train', async () => {
    setup('new', 6, ['full_gym']);
    mockData.exercises = library();
    await open();
    expect(screen.getAllByText('Beginner · 3 days').length).toBeGreaterThan(0);
    expect(
      screen.getByText('Fits in the 6 days a week you can train, with what you have.'),
    ).toBeTruthy();
  });

  it('suggests nothing when no starter fits, and still lists them', async () => {
    setup('new', 1, ['bodyweight']);
    mockData.exercises = library();
    await open();
    expect(screen.queryByText(t('authPlanSuggested'))).toBeNull();
    expect(screen.getByText(t('trainStartersTitle'))).toBeTruthy();
  });

  it('answers that cannot be read stop nothing', async () => {
    mockSnapshot.mockRejectedValue(new Error('offline'));
    mockData.exercises = library();
    await open();
    expect(screen.getByText(t('trainStartersTitle'))).toBeTruthy();
  });

  it('says it is looking until the first sync has ended, not that there is nothing', async () => {
    mockSync.lastLoadedAt = null;
    await open();
    expect(screen.getByText(t('authPlanFinding'))).toBeTruthy();
    expect(screen.queryByText(t('authPlanStarters'))).toBeNull();
    press(t('authPlanLater')); // and it holds no one up
    await settle();
    expect(screen.getByText(tf('authDoneTitle', { name: 'Arjun' }))).toBeTruthy();
  });

  it('offline ends the looking', async () => {
    mockSync.lastLoadedAt = null;
    mockSync.offline = true;
    await open();
    expect(screen.getByText(t('authPlanStarters'))).toBeTruthy();
  });

  it('is the last step of the progress bar', async () => {
    await open();
    expect(screen.getByLabelText(tf('authStepOf', { step: 5, total: 5 }))).toBeTruthy();
  });
});
