import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  GYM_ID,
  memberState,
  mockDismissTo,
  mockNavigation,
  mockPush,
  mockRouteParams,
  resetScreenState,
  setRole,
  show,
} from '../../screens/__tests__/harness';
import { t, tf } from '@/lib/i18n';
import { TemplatesScreen } from '../TemplatesScreen';
import { TemplateEditScreen } from '../TemplateEditScreen';
import { OffersScreen } from '../OffersScreen';
import { NewOfferScreen } from '../NewOfferScreen';
import { createFake, EXERCISE, KID, PRIYA, TEMPLATE_ID, UNLINKED } from './fake-offers';

let fake = createFake();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (name: string, args?: unknown) => mockFake().rpc(name, args),
    from: () => mockFake().from(),
  }),
}));
function mockFake() {
  return fake;
}
jest.mock('@/data/gym-api', () => ({
  listMembers: jest.fn(async (_gym: string, search: string) => {
    const rows = mockFake().state.members.filter((m) =>
      m.name.toLowerCase().includes(search.toLowerCase()),
    );
    return { members: rows, count: rows.length };
  }),
}));

const press = async (name: string, index = 0) => {
  await act(async () => {
    fireEvent.press(screen.getAllByRole('button', { name })[index]!);
  });
};
/** A template's actions sit behind its row on the hub (frame 73:690 draws the rows alone). */
const openTemplate = async (name: string) => {
  await act(async () => {
    fireEvent.press(screen.getAllByRole('button', { name: new RegExp(`^${name} · `) })[0]!);
  });
};
const type = async (label: string, value: string) => {
  await act(async () => {
    fireEvent.changeText(screen.getByLabelText(label), value);
  });
};
const commands = () => fake.state.commands.map((c) => c.kind);
const assertSignedIn = jest.fn(async () => {});

beforeEach(() => {
  resetScreenState();
  fake = createFake();
  assertSignedIn.mockReset();
  assertSignedIn.mockResolvedValue(undefined);
  memberState.store = {
    getSnapshot: () => ({ drafts: {} }),
    saveDraft: async () => {},
    mutateDraft: async () => {},
    assertSignedIn,
  };
  memberState.data = {
    exercises: [
      EXERCISE,
      {
        ...EXERCISE,
        id: '00000000-0000-4000-8000-000000000901',
        name: 'My private move',
        ownerId: PRIYA.id,
      },
      { ...EXERCISE, id: '00000000-0000-4000-8000-000000000902', name: 'Old move', archived: true },
    ],
  };
});

describe('O-23 templates', () => {
  it('lists each template with its version and size, and opens create, edit, offer and offers', async () => {
    await show(<TemplatesScreen />);
    expect(
      screen.getByText(tf('gpCardTitle', { name: 'Strength block', version: 1 })),
    ).toBeTruthy();
    expect(screen.getByText(tf('gpCounts', { days: 1, exercises: 1 }))).toBeTruthy();
    expect(screen.getByText(t('gpHistoryBody'))).toBeTruthy();
    await press(t('gpCreate'));
    expect(
      screen.queryByRole('button', { name: tf('gpEditNamed', { name: 'Strength block' }) }),
    ).toBeNull();
    await openTemplate('Strength block');
    await press(tf('gpEditNamed', { name: 'Strength block' }));
    await openTemplate('Strength block');
    await press(tf('gpOfferNamed', { name: 'Strength block' }));
    await press(t('gpSeeOffers'));
    expect(mockPush.mock.calls.map((c) => c[0])).toEqual([
      { pathname: '/gym/[gymId]/programme-template', params: { gymId: GYM_ID } },
      {
        pathname: '/gym/[gymId]/programme-template',
        params: { gymId: GYM_ID, templateId: TEMPLATE_ID },
      },
      {
        pathname: '/gym/[gymId]/programme-offer',
        params: { gymId: GYM_ID, templateId: TEMPLATE_ID },
      },
      { pathname: '/gym/[gymId]/programme-offers', params: { gymId: GYM_ID } },
    ]);
  });

  it('says so when there is no template yet', async () => {
    fake.state.templates = [];
    await show(<TemplatesScreen />);
    expect(screen.getByText(t('gpHubEmptyTitle'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('gpCreate') })).toBeTruthy();
  });

  it('archives only after confirming, says accepted copies stay, and can restore', async () => {
    await show(<TemplatesScreen />);
    await openTemplate('Strength block');
    await press(tf('gpArchiveNamed', { name: 'Strength block' }));
    expect(screen.getByText(tf('gpArchiveBody', { name: 'Strength block' }))).toBeTruthy();
    expect(commands()).toEqual([]);
    await press(t('gpArchiveConfirm'));
    expect(commands()).toEqual(['template.archive']);
    expect(screen.getByText(t('gpArchived'))).toBeTruthy();
    await press(tf('gpRestoreNamed', { name: 'Strength block' }));
    expect(commands()).toEqual(['template.archive', 'template.restore']);
  });

  it('moves a template by its position', async () => {
    fake.state.templates.push({
      ...fake.state.templates[0]!,
      id: '00000000-0000-4000-8000-000000000501',
    });
    await show(<TemplatesScreen />);
    await openTemplate('Strength block');
    await press(tf('gpMoveDownNamed', { name: 'Strength block' }));
    expect(fake.state.commands[0]).toMatchObject({
      kind: 'template.move',
      payload: { templateId: TEMPLATE_ID, position: 1 },
    });
  });

  it.each(['front_desk'] as const)(
    '%s reads nothing and sees an unauthorised state',
    async (role) => {
      setRole(role);
      await show(<TemplatesScreen />);
      expect(screen.getByText(t('gymUnavailableTitle'))).toBeTruthy();
      expect(fake.state.reads).toEqual([]);
    },
  );

  it('shows a failed read as an error with a retry, never an empty list', async () => {
    fake.state.fail.set('gym_programme_templates_v1', {
      code: '',
      message: 'Network request failed',
    });
    await show(<TemplatesScreen />);
    expect(screen.queryByText(t('gpHubEmptyTitle'))).toBeNull();
    await press(t('tryAgain'));
    expect(
      screen.getByText(tf('gpCardTitle', { name: 'Strength block', version: 1 })),
    ).toBeTruthy();
  });
});

describe('O-23 editor', () => {
  const edit = async () => {
    mockRouteParams.templateId = TEMPLATE_ID;
    await show(<TemplateEditScreen />);
  };

  it('saves an edit as the next version, with the staff note, over the version it read', async () => {
    await edit();
    expect(screen.getByText(tf('gpEditingVersion', { version: 1, next: 2 }))).toBeTruthy();
    expect(screen.getByText(t('gpKeepVersion'))).toBeTruthy();
    await type(t('programmeName'), 'Strength block B');
    await press(tf('gpSaveVersion', { version: 2 }));
    expect(fake.state.commands[0]!.payload).toMatchObject({
      templateId: TEMPLATE_ID,
      baseVersion: 1,
      name: 'Strength block B',
      staffNote: 'STAFF ONLY NOTE',
    });
    expect(screen.getByText(tf('gpSaved', { version: 2 }))).toBeTruthy();
    expect(screen.getByRole('button', { name: tf('gpSaveVersion', { version: 3 }) })).toBeTruthy();
  });

  it('keeps the edit on a conflict and reads the latest version only when asked', async () => {
    await edit();
    await type(t('programmeName'), 'My edit');
    fake.state.templates[0]!.versions.push({
      ...fake.state.templates[0]!.versions[0]!,
      version: 2,
    });
    await press(tf('gpSaveVersion', { version: 2 }));
    expect(screen.getByText(t('gpHint_version_changed'))).toBeTruthy();
    expect(screen.getByDisplayValue('My edit')).toBeTruthy();
    await press(t('gpReloadLatest'));
    expect(screen.getByDisplayValue('Strength block')).toBeTruthy();
    expect(screen.getByText(tf('gpEditingVersion', { version: 2, next: 3 }))).toBeTruthy();
  });

  it('creates a template from the FitLog library only, with no private or archived exercise', async () => {
    await show(<TemplateEditScreen />);
    await press(t('gpSaveNew'));
    expect(screen.getByText(t('trainEditNameNeeded'))).toBeTruthy();
    await type(t('programmeName'), 'New block');
    await press(t('trainEditUntitledDay'));
    await type(t('dayName'), 'Push');
    await press(t('addExercise'));
    expect(screen.queryByText('My private move')).toBeNull();
    expect(screen.queryByText('Old move')).toBeNull();
    await press(EXERCISE.name);
    await press(t('trainEditDone'));
    await press(t('gpSaveNew'));
    expect(fake.state.commands[0]!.payload).toMatchObject({ baseVersion: 0, name: 'New block' });
    expect(fake.state.commands[0]!.payload.days[0].exercises[0].exerciseId).toBe(EXERCISE.id);
    expect(screen.getByText(tf('gpSaved', { version: 1 }))).toBeTruthy();
  });

  it('offers staff no progression rule, and saves no progression (AP-3: templates carry none)', async () => {
    await show(<TemplateEditScreen />);
    await type(t('programmeName'), 'New block');
    await press(t('trainEditUntitledDay'));
    await type(t('dayName'), 'Push');
    await press(t('addExercise'));
    await press(EXERCISE.name);
    await press(EXERCISE.name);
    expect(screen.getByLabelText(t('setCount'))).toBeTruthy();
    expect(screen.queryByText(t('progressionRuleTitle'))).toBeNull();
    expect(screen.queryByText(t('progressionRuleLinear'))).toBeNull();
    await press(t('save'));
    await press(t('trainEditDone'));
    await press(t('gpSaveNew'));
    expect(fake.state.commands[0]!.payload.days[0].exercises[0]).not.toHaveProperty('progression');
  });

  it('an archived template can only be restored', async () => {
    fake.state.templates[0]!.archived = true;
    await edit();
    expect(screen.getByText(t('gpArchivedNote'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: tf('gpSaveVersion', { version: 2 }) })).toBeNull();
    await press(tf('gpRestoreNamed', { name: 'Strength block' }));
    expect(commands()).toEqual(['template.restore']);
  });

  it('front desk reads nothing', async () => {
    setRole('front_desk');
    await edit();
    expect(screen.getByText(t('gymUnavailableTitle'))).toBeTruthy();
    expect(fake.state.reads).toEqual([]);
  });
});

const seedOffers = () => {
  const base = {
    memberId: PRIYA.id,
    templateId: TEMPLATE_ID,
    version: 1,
    sentAt: '2026-12-20T06:00:00+00:00',
  };
  fake.state.offers.push(
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000801',
      status: 'accepted',
      decidedAt: '2026-12-21T06:00:00+00:00',
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000802',
      memberId: UNLINKED.id,
      status: 'pending',
      decidedAt: null,
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000803',
      memberId: KID.id,
      status: 'declined',
      decidedAt: '2026-12-21T06:00:00+00:00',
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000804',
      memberId: KID.id,
      status: 'withdrawn',
      decidedAt: '2026-12-21T06:00:00+00:00',
    },
  );
};

describe('O-24 offers', () => {
  it('shows each offer\u2019s member, status and time, and withdraw on a pending one only', async () => {
    seedOffers();
    await show(<OffersScreen />);
    for (const [member, status] of [
      [PRIYA.name, t('gpStatus_accepted')],
      [UNLINKED.name, t('gpStatus_pending')],
      [KID.name, t('gpStatus_declined')],
      [KID.name, t('gpStatus_withdrawn')],
    ])
      expect(
        screen.getByText(tf('gpOfferTitle', { member: member!, status: status! })),
      ).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^take back/i })).toHaveLength(1);
    expect(screen.getByText(t('gpPrivacy'))).toBeTruthy();
    expect(new Set(fake.state.reads)).toEqual(new Set(['gym_offers_v1']));
  });

  it('withdraws only after confirming', async () => {
    seedOffers();
    await show(<OffersScreen />);
    await press(tf('gpWithdrawNamed', { member: UNLINKED.name }));
    expect(commands()).toEqual([]);
    await press(t('gpWithdrawConfirm'));
    expect(commands()).toEqual(['offer.withdraw']);
    expect(
      screen.getAllByText(
        tf('gpOfferTitle', { member: UNLINKED.name, status: t('gpStatus_withdrawn') }),
      ),
    ).toHaveLength(1);
    expect(
      screen.queryByRole('button', { name: tf('gpWithdrawNamed', { member: UNLINKED.name }) }),
    ).toBeNull();
  });

  it('an accept that won the race explains itself and shows the accepted state', async () => {
    seedOffers();
    await show(<OffersScreen />);
    await press(tf('gpWithdrawNamed', { member: UNLINKED.name }));
    fake.state.offers[1]!.status = 'accepted';
    fake.state.offers[1]!.decidedAt = '2026-12-22T06:00:00+00:00';
    await press(t('gpWithdrawConfirm'));
    expect(screen.getByText(t('gpHint_already_accepted'))).toBeTruthy();
    expect(
      screen.getByText(
        tf('gpOfferTitle', { member: UNLINKED.name, status: t('gpStatus_accepted') }),
      ),
    ).toBeTruthy();
  });

  it('says so when there are none, and drops the list after a refusal', async () => {
    await show(<OffersScreen />);
    expect(screen.getByText(t('gpOffersEmptyTitle'))).toBeTruthy();
    screen.unmount();
    seedOffers();
    fake.state.fail.set('gym_offers_v1', { code: '42501', message: 'x' });
    await show(<OffersScreen />);
    expect(screen.queryByText(PRIYA.name, { exact: false })).toBeNull();
  });
});

describe('O-24a a new offer', () => {
  const begin = async () => {
    mockRouteParams.templateId = TEMPLATE_ID;
    await show(<NewOfferScreen />);
  };
  const choose = async (name: string) => {
    await press(name);
  };

  it('previews the programme, the gym and the member, then sends exactly the chosen version', async () => {
    fake.state.templates[0]!.versions.push({
      ...fake.state.templates[0]!.versions[0]!,
      version: 2,
      name: 'Strength block v2',
    });
    await begin();
    await choose(PRIYA.name);
    expect(screen.getByText(tf('gpEligible', { member: PRIYA.name }))).toBeTruthy();
    expect(screen.getByText(tf('gpFromGym', { gym: 'Iron Works' }))).toBeTruthy();
    expect(screen.getByText(t('gpDecidesBody'))).toBeTruthy();
    expect(screen.getByText('Bench press', { exact: false })).toBeTruthy();
    await act(async () => {
      fireEvent.press(
        screen.getByRole('radio', {
          name: tf('gpVersionItem', { name: 'Strength block', version: 1 }),
        }),
      );
    });
    await press(t('gpSend'));
    expect(fake.state.commands[0]!.payload).toMatchObject({
      memberId: PRIYA.id,
      templateId: TEMPLATE_ID,
      version: 1,
    });
    expect(screen.getByText(tf('gpSentTo', { member: PRIYA.name }))).toBeTruthy();
    await press(t('gpBackOffers'));
    expect(mockDismissTo).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/programme-offers',
      params: { gymId: GYM_ID },
    });
  });

  it.each([
    [KID.name, 'gpBlock_not_adult'],
    [UNLINKED.name, 'gpBlock_not_linked'],
  ] as const)('says why %s cannot be offered, with no send button', async (name, key) => {
    await begin();
    await choose(name);
    expect(screen.getByText(tf('gpBlocked', { member: name }))).toBeTruthy();
    expect(screen.getByText(t(key), { exact: false })).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('gpSend') })).toBeNull();
  });

  it('keeps the choice when the send gets no answer, and a retry is the same offer and command', async () => {
    await begin();
    await choose(PRIYA.name);
    fake.state.fail.set('gym_programme_command_v1', {
      code: '',
      message: 'Network request failed',
    });
    await press(t('gpSend'));
    expect(screen.getByText(t('ownErrOffline'), { exact: false })).toBeTruthy();
    expect(screen.getByText(t('gpNotSent'), { exact: false })).toBeTruthy();
    expect(screen.getByText(tf('gpEligible', { member: PRIYA.name }))).toBeTruthy();
    fake.state.fail.set('gym_programme_command_v1', {
      code: '',
      message: 'Network request failed',
    });
    const seen: any[] = [];
    const rpc = fake.rpc;
    fake.rpc = async (name: string, args?: any) => {
      if (name === 'gym_programme_command_v1') seen.push(args.p_command);
      return rpc(name, args);
    };
    await press(t('gpSend'));
    await press(t('gpSend'));
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]);
  });

  it('sends nothing when the signed-in account has changed', async () => {
    await begin();
    await choose(PRIYA.name);
    assertSignedIn.mockRejectedValue(new Error('account changed'));
    await press(t('gpSend'));
    expect(commands()).toEqual([]);
  });

  it('searches the register, and front desk reads nothing', async () => {
    await begin();
    await type(t('gpSearchMembers'), 'zzz');
    expect(screen.getByText(t('gpNoMembers'))).toBeTruthy();
    screen.unmount();
    fake.state.reads.length = 0;
    setRole('front_desk');
    await begin();
    expect(screen.getByText(t('gymUnavailableTitle'))).toBeTruthy();
    expect(fake.state.reads).toEqual([]);
  });

  it('asks which template when none was given', async () => {
    await show(<NewOfferScreen />);
    expect(screen.getByText(t('gpChooseTemplate'))).toBeTruthy();
    await press(tf('gpCardTitle', { name: 'Strength block', version: 1 }));
    expect(screen.getByLabelText(t('gpSearchMembers'))).toBeTruthy();
  });
});

describe('both themes, Hindi and large text', () => {
  it.each([
    ['dark', 'en'],
    ['light', 'en'],
    ['dark', 'hi'],
    ['light', 'hi'],
  ] as const)('hub and offers in %s, %s', async (scheme, locale) => {
    seedOffers();
    await show(<TemplatesScreen />, { scheme, locale });
    expect(screen.getByText(t('gpHubTitle'))).toBeTruthy();
    screen.unmount();
    await show(<OffersScreen />, { scheme, locale });
    expect(screen.getByText(t('gpPrivacy'))).toBeTruthy();
    expect(within(screen.root).queryAllByText(/\{[a-z]+\}/i)).toEqual([]);
  });
});

/** Asks the screen to be left, as the header arrow or the system back does; true when the screen held it. */
const leave = async () => {
  const preventDefault = jest.fn();
  await act(async () => {
    mockNavigation.leaving.forEach((l) =>
      l({ preventDefault, data: { action: { type: 'GO_BACK' } } }),
    );
  });
  return preventDefault.mock.calls.length > 0;
};

describe('review fixes: what a lost answer, a conflict or a back press must not lose', () => {
  const edit = async () => {
    mockRouteParams.templateId = TEMPLATE_ID;
    await show(<TemplateEditScreen />);
  };
  const name = () => screen.getByLabelText(t('programmeName')).props.value as string;

  it('moves past an archived template to the shown neighbour', async () => {
    const [first] = fake.state.templates;
    const copy = (n: number, label: string, archived: boolean) => ({
      ...first!,
      id: `00000000-0000-4000-8000-000000000${n}`,
      archived,
      versions: [{ ...first!.versions[0]!, name: label }],
    });
    fake.state.templates.push(copy(501, 'Old block', true), copy(502, 'Leg block', false));
    await show(<TemplatesScreen />);
    await openTemplate('Strength block');
    await press(tf('gpMoveDownNamed', { name: 'Strength block' }));
    expect(fake.state.templates.filter((x) => !x.archived).map((x) => x.versions[0]!.name)).toEqual(
      ['Leg block', 'Strength block'],
    );
  });

  it('keeps what is typed while a save is still going', async () => {
    await edit();
    await type(t('programmeName'), 'Saved name');
    let release = () => {};
    const rpc = fake.rpc;
    fake.rpc = async (route: string, args?: any) => {
      if (route === 'gym_programme_command_v1')
        await new Promise<void>((resolve) => (release = resolve));
      return rpc(route, args);
    };
    await press(tf('gpSaveVersion', { version: 2 }));
    await type(t('programmeName'), 'Typed later');
    await act(async () => release());
    expect(name()).toBe('Typed later');
    expect(screen.queryByText(tf('gpSaved', { version: 2 }))).toBeNull();
    expect(screen.getByRole('button', { name: tf('gpSaveVersion', { version: 3 }) })).toBeTruthy();
  });

  it('a save whose answer was lost is replayed, not applied twice', async () => {
    await edit();
    await type(t('programmeName'), 'Once');
    fake.state.lose.add('gym_programme_command_v1');
    await press(tf('gpSaveVersion', { version: 2 }));
    await press(tf('gpSaveVersion', { version: 2 }));
    expect(fake.state.templates[0]!.versions).toHaveLength(2);
    expect(screen.getByText(tf('gpSaved', { version: 2 }))).toBeTruthy();
  });

  it('a send whose answer was lost is replayed as the same single offer', async () => {
    mockRouteParams.templateId = TEMPLATE_ID;
    await show(<NewOfferScreen />);
    await press(PRIYA.name);
    fake.state.lose.add('gym_programme_command_v1');
    await press(t('gpSend'));
    await press(t('gpSend'));
    expect(fake.state.offers).toHaveLength(1);
    expect(screen.getByText(tf('gpSentTo', { member: PRIYA.name }))).toBeTruthy();
  });

  it('a new template that was saved but edited after a lost answer offers the saved version', async () => {
    await show(<TemplateEditScreen />);
    await type(t('programmeName'), 'Fresh block');
    await press(t('trainEditUntitledDay'));
    await type(t('dayName'), 'Push');
    await press(t('addExercise'));
    await press(EXERCISE.name);
    await press(t('trainEditDone'));
    fake.state.lose.add('gym_programme_command_v1');
    await press(t('gpSaveNew'));
    await type(t('programmeName'), 'Fresh block B');
    await press(t('gpSaveNew'));
    expect(screen.getByText(t('gpHint_template_exists'))).toBeTruthy();
    await press(t('gpReloadLatest'));
    expect(name()).toBe('Fresh block');
    expect(screen.getByRole('button', { name: tf('gpSaveVersion', { version: 2 }) })).toBeTruthy();
  });

  it('an archive whose answer was lost does not swallow a later archive', async () => {
    await show(<TemplatesScreen />);
    fake.state.lose.add('gym_programme_command_v1');
    await openTemplate('Strength block');
    await press(tf('gpArchiveNamed', { name: 'Strength block' }));
    await press(t('gpArchiveConfirm'));
    screen.unmount();
    await show(<TemplatesScreen />);
    await press(tf('gpRestoreNamed', { name: 'Strength block' }));
    await openTemplate('Strength block');
    await press(tf('gpArchiveNamed', { name: 'Strength block' }));
    await press(t('gpArchiveConfirm'));
    expect(fake.state.templates[0]!.archived).toBe(true);
  });

  it('a second archive after a restore is a new command, not a replay of the first', async () => {
    await show(<TemplatesScreen />);
    for (const step of ['archive', 'restore', 'archive'] as const) {
      if (step === 'restore') {
        await press(tf('gpRestoreNamed', { name: 'Strength block' }));
        continue;
      }
      await openTemplate('Strength block');
      await press(tf('gpArchiveNamed', { name: 'Strength block' }));
      await press(t('gpArchiveConfirm'));
    }
    expect(fake.state.templates[0]!.archived).toBe(true);
  });

  it('drops a list already on screen when the next read is refused', async () => {
    seedOffers();
    await show(<OffersScreen />);
    expect(screen.getAllByText(UNLINKED.name, { exact: false }).length).toBeGreaterThan(0);
    await press(tf('gpWithdrawNamed', { member: UNLINKED.name }));
    fake.state.fail.set('gym_programme_command_v1', { code: '42501', message: 'x' });
    fake.state.fail.set('gym_offers_v1', { code: '42501', message: 'x' });
    await press(t('gpWithdrawConfirm'));
    expect(screen.queryByText(UNLINKED.name, { exact: false })).toBeNull();
    expect(screen.queryByText(PRIYA.name, { exact: false })).toBeNull();
  });

  it('back from a day closes the day and keeps the edit', async () => {
    await edit();
    await press('Push');
    await type(t('dayName'), 'Push heavy');
    expect(await leave()).toBe(true);
    expect(screen.getByText('Push heavy')).toBeTruthy();
    expect(screen.getByLabelText(t('programmeName'))).toBeTruthy();
  });

  it('leaving with unsaved edits asks first; keeping them stays, discarding leaves', async () => {
    await edit();
    expect(await leave()).toBe(false);
    await type(t('programmeName'), 'Half done');
    expect(await leave()).toBe(true);
    expect(screen.getByText(t('gpDiscardTitle'))).toBeTruthy();
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    await press(t('gpKeepEditing'));
    expect(name()).toBe('Half done');
    expect(await leave()).toBe(true);
    await press(t('gpDiscard'));
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
  });

  it('after a save there is nothing to ask about', async () => {
    await edit();
    await type(t('programmeName'), 'Done');
    await press(tf('gpSaveVersion', { version: 2 }));
    expect(await leave()).toBe(false);
  });

  it('shows the day notes the member will get', async () => {
    fake.state.templates[0]!.versions[0]!.days[0]!.notes = 'Warm up the shoulders first.';
    mockRouteParams.templateId = TEMPLATE_ID;
    await show(<NewOfferScreen />);
    await press(PRIYA.name);
    expect(screen.getByText('Warm up the shoulders first.')).toBeTruthy();
  });

  it('archives from the editor, and changes a prescription in a day', async () => {
    await edit();
    await press('Push');
    await act(async () => {
      fireEvent.press(screen.getByText(EXERCISE.name));
    });
    await type(t('setCount'), '5');
    await press(t('save'));
    await press(t('trainEditDone'));
    await press(tf('gpSaveVersion', { version: 2 }));
    expect(fake.state.commands[0]!.payload.days[0].exercises[0].sets).toBe(5);
    await press(t('gpArchiveConfirm'));
    await press(t('gpArchiveConfirm'), 1);
    expect(fake.state.templates[0]!.archived).toBe(true);
  });
});
