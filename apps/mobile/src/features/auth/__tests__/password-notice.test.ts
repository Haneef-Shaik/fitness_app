import { passwordNotKept } from '../password-notice';

// Who is told their password was not kept: a member who signed up by email and whose account stores none (QA-12).

type Backend = NonNullable<Parameters<typeof passwordNotKept>[0]>;

const backend = (provider: string | null, stored: unknown, error: unknown = null) => {
  const rpc = jest.fn(async () => ({ data: stored, error }));
  const session = provider ? { user: { app_metadata: { provider } } } : null;
  const getSession = jest.fn(async () => ({ data: { session }, error: null }));
  return { rpc, auth: { getSession } } as unknown as Backend & { rpc: jest.Mock };
};

describe('passwordNotKept', () => {
  it('is true for an email account with no stored password', async () => {
    const asked = backend('email', false);
    await expect(passwordNotKept(asked)).resolves.toBe(true);
    expect(asked.rpc).toHaveBeenCalledWith('account_password_set_v1');
  });

  it.each([
    ['has a stored password', backend('email', true)],
    ['signed up with Google', backend('google', false)],
    ['has no session', backend(null, false)],
    ['is on a server without the call', backend('email', null, { code: 'PGRST202' })],
  ])('is false for an account that %s', async (_name, asked) => {
    await expect(passwordNotKept(asked)).resolves.toBe(false);
  });

  it('is false, never a failure, when the phone cannot ask', async () => {
    const broken = {
      auth: { getSession: jest.fn(async () => Promise.reject(new Error('storage'))) },
    } as unknown as Backend;
    await expect(passwordNotKept(broken)).resolves.toBe(false);
  });
});
