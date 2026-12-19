import { loadProfile } from '../api';

// QA-3.rest cold start: the account check (`auth.getUser`) and the profile read go out together, so opening the workspace waits one
// round trip, not two. The answers are the same as before: a failed check is thrown, no user is null, a row maps to a profile.

const USER = '11111111-1111-4111-8111-111111111111';
const ROW = {
  id: USER,
  display_name: 'Arjun',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weight_unit: 'kg',
  length_unit: 'cm',
  weekly_goal: 3,
};
const mockClient = {
  auth: { getSession: jest.fn(), getUser: jest.fn() },
  from: jest.fn(),
};
jest.mock('@/lib/supabase', () => ({ requireBackend: () => mockClient }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));

const read = (result: object) => {
  const chain: Record<string, jest.Mock> = {};
  chain.select = jest.fn(() => chain);
  chain.eq = jest.fn(() => chain);
  chain.maybeSingle = jest.fn(async () => result);
  return chain;
};

beforeEach(() => {
  mockClient.auth.getSession.mockReset().mockResolvedValue({
    data: { session: { user: { id: USER } } },
    error: null,
  });
  mockClient.auth.getUser.mockReset();
  mockClient.from.mockReset();
});

it('starts the profile read before the account check has answered', async () => {
  let answerUser: (value: object) => void = () => {};
  mockClient.auth.getUser.mockReturnValue(
    new Promise((resolve) => {
      answerUser = resolve;
    }),
  );
  const chain = read({ data: ROW, error: null });
  mockClient.from.mockReturnValue(chain);
  const pending = loadProfile();
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
  expect(mockClient.from).toHaveBeenCalledWith('profiles');
  expect(chain.eq).toHaveBeenCalledWith('id', USER);
  answerUser({ data: { user: { id: USER } }, error: null });
  await expect(pending).resolves.toEqual({
    id: USER,
    displayName: 'Arjun',
    timezone: 'Asia/Kolkata',
    locale: 'en',
    weightUnit: 'kg',
    lengthUnit: 'cm',
    weeklyGoal: 3,
  });
});

it('a failed account check is thrown, whatever the profile read says', async () => {
  const refusal = Object.assign(new Error('gone'), { status: 403 });
  mockClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: refusal });
  mockClient.from.mockReturnValue(read({ data: ROW, error: null }));
  await expect(loadProfile()).rejects.toBe(refusal);
});

it('no signed-in user is no profile, and nothing is read for nobody', async () => {
  mockClient.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  mockClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  expect(await loadProfile()).toBeNull();
  expect(mockClient.from).not.toHaveBeenCalled();
});

it('an account check that names another user than the session is no profile, and a read error is thrown', async () => {
  mockClient.auth.getUser.mockResolvedValue({
    data: { user: { id: 'someone-else' } },
    error: null,
  });
  mockClient.from.mockReturnValue(read({ data: ROW, error: null }));
  expect(await loadProfile()).toBeNull();
  const broken = { message: 'read failed' };
  mockClient.auth.getUser.mockResolvedValue({ data: { user: { id: USER } }, error: null });
  mockClient.from.mockReturnValue(read({ data: null, error: broken }));
  await expect(loadProfile()).rejects.toBe(broken);
});

it('a user with no profile row reads as null', async () => {
  mockClient.auth.getUser.mockResolvedValue({ data: { user: { id: USER } }, error: null });
  mockClient.from.mockReturnValue(read({ data: null, error: null }));
  expect(await loadProfile()).toBeNull();
});
