import type { GymAccess, Source } from '../deep-link';
import { gymEntryTarget, isGymEntryPath } from '../gym-entry';

const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ready = (roles: [string, string][], linked: [string, string][] = []): Source<GymAccess> => ({
  status: 'ready',
  value: { roles: new Map(roles), linked: new Map(linked) },
});

describe('gymEntryTarget: the bare gym path is the entry to that workspace', () => {
  it('opens Today for each staff role and the card for a linked member', () => {
    for (const role of ['owner', 'manager', 'front_desk']) {
      expect(gymEntryTarget(`/gym/${GYM}`, ready([[GYM, role]]))).toBe(`/gym/${GYM}/today`);
    }
    expect(gymEntryTarget(`/gym/${GYM}`, ready([], [[GYM, 'member-1']]))).toBe(`/gym/${GYM}/card`);
  });

  it('reads an upper-case id and a trailing slash, and answers with the lower-case id', () => {
    const access = ready([[GYM, 'owner']]);
    expect(gymEntryTarget(`/gym/${GYM.toUpperCase()}`, access)).toBe(`/gym/${GYM}/today`);
    expect(gymEntryTarget(`/gym/${GYM}/`, access)).toBe(`/gym/${GYM}/today`);
  });

  it('is staff first when the account is both staff and a linked member', () => {
    expect(gymEntryTarget(`/gym/${GYM}`, ready([[GYM, 'manager']], [[GYM, 'm']]))).toBe(
      `/gym/${GYM}/today`,
    );
  });

  it('gives the card, not Today, to a retired trainer role that is also a linked member', () => {
    expect(gymEntryTarget(`/gym/${GYM}`, ready([[GYM, 'trainer']], [[GYM, 'm']]))).toBe(
      `/gym/${GYM}/card`,
    );
  });

  it('answers nothing for a gym the account holds nothing in, even when it holds one elsewhere', () => {
    expect(gymEntryTarget(`/gym/${OTHER}`, ready([[GYM, 'owner']]))).toBeNull();
    expect(gymEntryTarget(`/gym/${GYM}`, ready([[GYM, 'trainer']]))).toBeNull();
  });

  it('answers nothing while the roles load or cannot be read', () => {
    expect(gymEntryTarget(`/gym/${GYM}`, { status: 'loading' })).toBeNull();
    expect(gymEntryTarget(`/gym/${GYM}`, { status: 'unavailable' })).toBeNull();
  });

  it.each([`/gym/${GYM}/today`, '/gym/not-a-uuid', '/gym', '/', `/gyms`, `/gym/${GYM}/a/b`])(
    'is not the entry path: %s',
    (path) => {
      expect(gymEntryTarget(path, ready([[GYM, 'owner']]))).toBeNull();
      expect(isGymEntryPath(path)).toBe(false);
    },
  );

  it('names the entry path for any gym id, so the gate can wait on loading roles', () => {
    expect(isGymEntryPath(`/gym/${GYM}`)).toBe(true);
    expect(isGymEntryPath(`/gym/${OTHER}/`)).toBe(true);
  });
});
