import { act, render } from '@testing-library/react-native';
import { AppState } from 'react-native';
import type { ShellValue } from '@/shell/ShellProvider';
import { sweepAllRosters } from '../roster-store';
import { RosterSweeper } from '../RosterSweeper';

const USER = '00000000-0000-4000-8000-0000000000aa';
const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

jest.mock('../roster-store', () => ({ sweepAllRosters: jest.fn(async () => {}) }));
const mockStore = { id: 'store' };
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({ store: mockStore, profile: { id: '00000000-0000-4000-8000-0000000000aa' } }),
}));
let mockShell: Pick<ShellValue, 'gyms'>;
jest.mock('@/shell/ShellProvider', () => ({ useShell: () => mockShell }));

const ready = (roles: [string, string][]) =>
  ({ gyms: { status: 'ready', value: { roles: new Map(roles), linked: new Map() } } }) as Pick<
    ShellValue,
    'gyms'
  >;

let listener: ((state: string) => void) | null = null;
const remove = jest.fn();
beforeEach(() => {
  jest.mocked(sweepAllRosters).mockClear();
  remove.mockClear();
  listener = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _: string,
    fn: (state: string) => void,
  ) => {
    listener = fn;
    return { remove };
  }) as never);
});

describe('RosterSweeper', () => {
  test('sweeps on open with the gyms where the account holds a staff role, and ignores a retired role', async () => {
    mockShell = ready([
      [GYM, 'front_desk'],
      [OTHER, 'trainer'],
    ]);
    render(<RosterSweeper />);
    await act(async () => {});
    const [, input] = jest.mocked(sweepAllRosters).mock.calls[0]!;
    expect(input.userId).toBe(USER);
    expect([...input.staffGyms!]).toEqual([GYM]);
  });

  test('while the roles are loading it sweeps by age and account only: no staff list, so nothing is purged on a guess', async () => {
    mockShell = { gyms: { status: 'loading' } } as Pick<ShellValue, 'gyms'>;
    render(<RosterSweeper />);
    await act(async () => {});
    expect(jest.mocked(sweepAllRosters).mock.calls[0]![1].staffGyms).toBeUndefined();
  });

  test('sweeps again when the app returns to the foreground, and not when it goes to the background', async () => {
    mockShell = ready([[GYM, 'owner']]);
    render(<RosterSweeper />);
    await act(async () => {});
    listener!('background');
    expect(sweepAllRosters).toHaveBeenCalledTimes(1);
    listener!('active');
    expect(sweepAllRosters).toHaveBeenCalledTimes(2);
  });

  test('stops listening when it unmounts', () => {
    mockShell = ready([[GYM, 'owner']]);
    render(<RosterSweeper />).unmount();
    expect(remove).toHaveBeenCalled();
  });
});
