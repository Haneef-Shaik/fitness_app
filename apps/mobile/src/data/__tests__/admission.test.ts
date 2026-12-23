import { createAdmission, holdSessionDeps } from '../admission';
import type { MemberSessionDeps } from '../member-session';

// G19.cold: a workspace opened before the server answered sends nothing until it has admitted the account.
const outcome = async (work: Promise<unknown>) => {
  const seen: { value: unknown } = { value: 'held' };
  void work.then(
    (value) => (seen.value = value),
    (error: { status?: number }) => (seen.value = `failed ${error.status}`),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  return seen;
};
const deps = (currentUserId: () => Promise<string | null>) =>
  ({ currentUserId }) as unknown as MemberSessionDeps;

it('holds who is signed in, which every send and load asks first, until the account is admitted', async () => {
  const admission = createAdmission();
  const ask = jest.fn(async () => 'u');
  const seen = await outcome(holdSessionDeps(deps(ask), admission).currentUserId());
  expect(seen.value).toBe('held');
  expect(ask).not.toHaveBeenCalled();
  admission.admit();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(seen.value).toBe('u');
});

it('fails as no network, now and later, once a look got no answer', async () => {
  const admission = createAdmission();
  const first = await outcome(admission.settled());
  admission.giveUp();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(first.value).toBe('failed 0');
  expect((await outcome(admission.settled())).value).toBe('failed 0');
});

it('lets work through after a later look admits the account', async () => {
  const admission = createAdmission();
  admission.giveUp();
  admission.admit();
  expect((await outcome(admission.settled())).value).toBeUndefined();
});

it('does not take back an admission', async () => {
  const admission = createAdmission();
  admission.admit();
  admission.giveUp();
  expect((await outcome(admission.settled())).value).toBeUndefined();
});
