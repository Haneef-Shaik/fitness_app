import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Text } from 'react-native';
import { createMemberStore, type MemberStore } from '@/data/member-store';
import { clearLinkedGyms, loadLinkedGyms, saveLinkedGyms } from '@/data/gym-linked-cache';
import { emptyMemberData, type LocalCache } from '@/data/types';
import { loadAcceptedConsent, loadGymAccess } from '../access';
import { discardShellAccess } from '../access-prefetch';
import { ShellProvider, useShell } from '../ShellProvider';

// G19.app: what the shell keeps of the gym links, when it forgets it, and when it lets it be used. It is only ever a separate field:
// the gym access itself is never 'ready' on the strength of what was kept.
jest.mock('../access', () => ({
  ...jest.requireActual<typeof import('../access')>('../access'),
  loadGymAccess: jest.fn(),
  loadAcceptedConsent: jest.fn(),
}));
const mockUserId = '00000000-0000-4000-8000-000000000001';
let mockStore: MemberStore;
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({ profile: { id: mockUserId }, store: mockStore }),
}));

const GYM = '00000000-0000-4000-8000-000000000002';
const MEMBER = '00000000-0000-4000-8000-000000000033';
const loadGyms = jest.mocked(loadGymAccess);
const links = new Map([[GYM, MEMBER]]);
const access = (linked: Map<string, string> = links) => ({
  roles: new Map<string, string>(),
  linked,
});

function newStore() {
  const cache: LocalCache = {
    read: async () => null,
    write: async () => {},
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
    close: async () => {},
  };
  return createMemberStore(
    {
      id: mockUserId,
      displayName: 'Fixture',
      timezone: 'Asia/Kolkata',
      locale: 'en',
      weightUnit: 'kg',
      lengthUnit: 'cm',
      weeklyGoal: 3,
    },
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}), assertOwner: async () => {} },
    () => MEMBER,
  );
}
function Probe() {
  const shell = useShell();
  return (
    <>
      <Text testID="gyms">{shell.gyms.status}</Text>
      <Text testID="kept">
        {shell.cachedLinked ? [...shell.cachedLinked.keys()].join() : 'none'}
      </Text>
      <Text testID="refresh" onPress={shell.refresh}>
        refresh
      </Text>
    </>
  );
}
const value = (id: string) => screen.getByTestId(id).props.children as string;
const start = async () => {
  render(
    <ShellProvider>
      <Probe />
    </ShellProvider>,
  );
  await act(async () => {});
};
const offline = () => loadGyms.mockRejectedValue(new Error('Network request failed'));

beforeEach(() => {
  discardShellAccess();
  mockStore = newStore();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() } as never);
  jest.mocked(loadAcceptedConsent).mockResolvedValue(new Set());
  loadGyms.mockReset();
});

it('keeps the links of a live answer, and offers none while the live answer is there', async () => {
  loadGyms.mockResolvedValue(access());
  await start();
  expect(value('gyms')).toBe('ready');
  expect(value('kept')).toBe('none');
  expect(loadLinkedGyms(mockStore)).toEqual(links);
});

it('offline, the access stays unavailable (never ready) and the kept links are offered beside it', async () => {
  await saveLinkedGyms(mockStore, links);
  offline();
  await start();
  expect(value('gyms')).toBe('unavailable');
  expect(value('kept')).toBe(GYM);
});

it('while the live answer has not come, the kept links are offered and the access stays loading', async () => {
  await saveLinkedGyms(mockStore, links);
  loadGyms.mockReturnValue(new Promise(() => {}));
  await start();
  expect(value('gyms')).toBe('loading');
  expect(value('kept')).toBe(GYM);
});

it('a live answer without the link removes what was kept', async () => {
  await saveLinkedGyms(mockStore, links);
  loadGyms.mockResolvedValue(access(new Map()));
  await start();
  expect(loadLinkedGyms(mockStore)).toBeNull();
});

it.each([{ status: 401 }, { status: 403 }, { code: '42501' }, { code: 'PGRST301' }])(
  'an answer that refuses the session (%o) removes what was kept and offers nothing',
  async (failure) => {
    await saveLinkedGyms(mockStore, links);
    loadGyms.mockRejectedValue(Object.assign(new Error('no'), failure));
    await start();
    expect(value('kept')).toBe('none');
    expect(loadLinkedGyms(mockStore)).toBeNull();
  },
);

it('a link forgotten while the app is open is withdrawn at once', async () => {
  await saveLinkedGyms(mockStore, links);
  offline();
  await start();
  await act(async () => {
    await mockStore.mutateDraft('gym-linked:v1', () => null);
  });
  expect(value('kept')).toBe('none');
});

it('a refused session offers nothing even when the kept copy could not be removed', async () => {
  await saveLinkedGyms(mockStore, links);
  jest.spyOn(mockStore, 'mutateDraft').mockRejectedValue(new Error('disk'));
  loadGyms.mockRejectedValue(Object.assign(new Error('no'), { status: 401 }));
  await start();
  expect(value('gyms')).toBe('unavailable');
  expect(value('kept')).toBe('none');
});

it('a copy that passes its maximum age while the app stays open is withdrawn at the next look', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-23T05:00:00.000Z'));
  await saveLinkedGyms(mockStore, links);
  offline();
  await start();
  expect(value('kept')).toBe(GYM);
  now.mockReturnValue(Date.parse('2026-12-31T05:00:00.000Z'));
  await act(async () => {
    fireEvent.press(screen.getByTestId('refresh'));
  });
  expect(value('kept')).toBe('none');
  now.mockRestore();
});

it('links cleared while the access read is in flight are not saved again by its answer (G19.cold)', async () => {
  let answer!: (value: ReturnType<typeof access>) => void;
  loadGyms.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await start();
  await act(async () => {
    await clearLinkedGyms(mockStore);
  });
  await act(async () => answer(access()));
  expect(value('gyms')).toBe('ready');
  expect(loadLinkedGyms(mockStore)).toBeNull();
});

it('an answer that refuses the session removes the kept cards too (G19.cold)', async () => {
  await mockStore.saveDraft(`gym-card:v1:${GYM}`, { card: {} });
  loadGyms.mockRejectedValue(Object.assign(new Error('no'), { status: 401 }));
  await start();
  expect(mockStore.getSnapshot().drafts[`gym-card:v1:${GYM}`]).toBeUndefined();
});
