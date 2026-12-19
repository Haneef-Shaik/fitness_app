import { recheckAdmission } from '../recheck-admission';

// An account opened offline skipped the gate, and a disabled account still renews its token (disabling is a status, not a
// ban). So when the network returns, the server is asked once what the account's status is, and a taken-back one is refused (D17).

const run = (check: jest.Mock, extra: Partial<Parameters<typeof recheckAdmission>[0]> = {}) => {
  const onRefused = jest.fn();
  const sleep = jest.fn(async () => {});
  return recheckAdmission({ check, onRefused, sleep, attempts: 3, gapMs: 5000, ...extra }).then(
    () => ({
      onRefused,
      sleep,
    }),
  );
};

describe('the account check after an offline open', () => {
  it('a disabled or deleted account is refused', async () => {
    const { onRefused } = await run(jest.fn(async () => 'refused'));
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  it('an active account is left open, and asked once', async () => {
    const check = jest.fn(async () => 'ok');
    const { onRefused } = await run(check);
    expect(check).toHaveBeenCalledTimes(1);
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('an answer that is a server refusal (a banned account) is a refusal too', async () => {
    const { onRefused } = await run(
      jest.fn(async () => Promise.reject({ status: 403, code: 'user_banned' })),
    );
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  it('no answer is asked again after the gap, and a late refusal still counts', async () => {
    const check = jest
      .fn()
      .mockRejectedValueOnce({ status: 0 })
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('refused');
    const { onRefused, sleep } = await run(check);
    expect(check).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledWith(5000);
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  it('gives up quietly after the last attempt: the next start asks through the gate', async () => {
    const check = jest.fn(async () => Promise.reject({ status: 0 }));
    const { onRefused } = await run(check);
    expect(check).toHaveBeenCalledTimes(3);
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('stops asking once told it is no longer wanted (the member left the account)', async () => {
    let wanted = true;
    const check = jest.fn(async () => {
      wanted = false;
      return 'refused';
    });
    const { onRefused } = await run(check, { isWanted: () => wanted });
    expect(onRefused).not.toHaveBeenCalled();
  });
});

describe('what the account check tells the refusal (AC30)', () => {
  it('a refusal that says the account no longer exists is passed on as erased', async () => {
    const { onRefused } = await run(
      jest.fn(async () => Promise.reject({ status: 403, code: 'user_not_found' })),
    );
    expect(onRefused).toHaveBeenCalledWith(true);
  });

  it('a banned account is not erased', async () => {
    const { onRefused } = await run(
      jest.fn(async () => Promise.reject({ status: 403, code: 'user_banned' })),
    );
    expect(onRefused).toHaveBeenCalledWith(false);
  });
});
