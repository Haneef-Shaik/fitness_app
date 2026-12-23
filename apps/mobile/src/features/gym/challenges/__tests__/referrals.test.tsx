import { answer, gymState, members, mockRpc, reset, sent, settle, show } from './harness';
import { Share } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import { t, tf } from '@/lib/i18n';
import { schemes, words } from '@/ui/__tests__/kit-harness';
import { ReferScreen } from '../../referrals/ReferScreen';
import { StaffReferralsScreen } from '../../referrals/StaffReferralsScreen';
import { MEMBER, OTHER } from './fixtures';

// N-08 and the staff side of referrals (G22.app; PRD 17). A member shares their code on purpose and sees counts only; no reward
// is promised. Every staff role may record one; only the owner or a manager may read the list or correct it.

beforeEach(reset);

const press = async (label: string) => {
  fireEvent.press(screen.getByRole('button', { name: label }));
  await settle();
  await settle();
};
const mine = (code: string | null = 'ABCDEFGHJK') => ({
  code,
  counts: { lead: 2, joined: 1, linked: 3 },
});

describe.each(['en', 'hi'] as const)('N-08 in %s', (locale) => {
  it.each(schemes)('shows my code and counts, and no other person (%s)', async (scheme) => {
    answer({ gym_my_referrals_v1: mine() });
    await show(<ReferScreen />, { scheme, locale });
    expect(screen.getByText('ABCDE-FGHJK')).toBeTruthy();
    expect(
      screen.getByLabelText(tf('chlStat', { label: t('chlStageLead'), count: 2 })),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(tf('chlStat', { label: t('chlStageLinked'), count: 3 })),
    ).toBeTruthy();
    expect(screen.getByText(t('chlReferNoReward'))).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('N-08 actions', () => {
  it('shares the code with the gym name only when asked', async () => {
    const native = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    answer({ gym_my_referrals_v1: mine() });
    await show(<ReferScreen />);
    expect(native).not.toHaveBeenCalled();
    await press(t('chlReferShare'));
    expect(native).toHaveBeenCalledWith({
      message: tf('chlReferMessage', { gym: 'Iron Works', code: 'ABCDE-FGHJK' }),
    });
    native.mockRestore();
  });

  it('makes a code on request', async () => {
    let code: string | null = null;
    answer({
      gym_my_referrals_v1: () => mine(code),
      gym_challenge_member_v1: () => {
        code = 'ABCDEFGHJK';
        return { code, created: true };
      },
    });
    await show(<ReferScreen />);
    await press(t('chlReferGet'));
    expect(sent('gym_challenge_member_v1')[0]).toMatchObject({
      kind: 'referral.code',
      payload: {},
    });
    expect(screen.getByText('ABCDE-FGHJK')).toBeTruthy();
  });

  it('cancels a code only after confirming', async () => {
    answer({ gym_my_referrals_v1: mine(), gym_challenge_member_v1: { revoked: true } });
    await show(<ReferScreen />);
    await press(t('chlReferRevoke'));
    expect(sent('gym_challenge_member_v1')).toEqual([]);
    await press(t('chlReferRevokeConfirm'));
    expect(sent('gym_challenge_member_v1')[0]).toMatchObject({ kind: 'referral.code.revoke' });
  });

  it('says why there can be no code', async () => {
    answer({
      gym_my_referrals_v1: mine(null),
      gym_challenge_member_v1: { refused: { message: 'x', code: 'PT422', hint: 'not_eligible' } },
    });
    await show(<ReferScreen />);
    await press(t('chlReferGet'));
    expect(screen.getByText(t('chlErrNotEligible'))).toBeTruthy();
  });
});

const referral = (over: Record<string, unknown> = {}) => ({
  id: '55555555-5555-4555-8555-555555555555',
  referrerMemberId: MEMBER,
  memberId: OTHER,
  stage: 'joined',
  recordedAt: '2026-12-10T06:00:00+00:00',
  joinedAt: '2026-12-11T06:00:00+00:00',
  linkedAt: null,
  voided: false,
  ...over,
});
const register = () => {
  members.rows = [
    { id: MEMBER, name: 'Asha Verma', number: 7 },
    { id: OTHER, name: 'Ravi Nair', number: 9 },
  ];
};
const fillRecord = async () => {
  fireEvent.changeText(screen.getByLabelText(t('chlCodeLabel')), 'abcde fghjk');
  fireEvent.changeText(screen.getByLabelText(t('chlFindMember')), 'Ra');
  await settle();
  await settle();
  fireEvent.press(screen.getByRole('button', { name: /Ravi Nair/ }));
  await settle();
};

describe('staff referrals', () => {
  it.each(['en', 'hi'] as const)(
    'lists attribution with register names for the owner (%s)',
    async (locale) => {
      gymState.role = 'owner';
      register();
      answer({ gym_referrals_v1: { referrals: [referral()] } });
      await show(<StaffReferralsScreen />, { locale });
      expect(
        screen.getByText(tf('chlReferredBy', { name: 'Ravi Nair', by: 'Asha Verma' })),
      ).toBeTruthy();
      expect(screen.getByText(t('chlStageJoined'))).toBeTruthy();
    },
  );

  it('gives the front desk the record form and never asks for the list', async () => {
    gymState.role = 'front_desk';
    register();
    answer({
      gym_referral_command_v1: {
        referralId: '00000000-0000-4000-8000-000000000001',
        memberId: OTHER,
        stage: 'lead',
      },
    });
    await show(<StaffReferralsScreen />);
    await fillRecord();
    await press(t('chlRecord'));
    expect(mockRpc.mock.calls.map(([name]) => name)).toEqual(['gym_referral_command_v1']);
    expect(sent('gym_referral_command_v1')[0]).toMatchObject({
      kind: 'referral.record',
      payload: { code: 'ABCDEFGHJK', memberId: OTHER, referralId: expect.any(String) },
    });
    expect(screen.getByText(t('chlRecorded'))).toBeTruthy();
  });

  it('refuses a short code before sending, and says why the gym refused a good one', async () => {
    gymState.role = 'front_desk';
    register();
    answer({
      gym_referral_command_v1: { refused: { message: 'x', code: 'PT422', hint: 'self_referral' } },
    });
    await show(<StaffReferralsScreen />);
    await fillRecord();
    fireEvent.changeText(screen.getByLabelText(t('chlCodeLabel')), 'abc');
    await press(t('chlRecord'));
    expect(screen.getByText(t('chlErrCodeShape'))).toBeTruthy();
    expect(sent('gym_referral_command_v1')).toEqual([]);
    fireEvent.changeText(screen.getByLabelText(t('chlCodeLabel')), 'ABCDE-FGHJK');
    await press(t('chlRecord'));
    expect(screen.getByText(t('chlErrSelfReferral'))).toBeTruthy();
  });

  it('voids a referral with a reason', async () => {
    gymState.role = 'manager';
    register();
    answer({
      gym_referrals_v1: { referrals: [referral()] },
      gym_referral_command_v1: {
        referralId: referral().id,
        action: 'void',
        replacementId: null,
      },
    });
    await show(<StaffReferralsScreen />);
    await press(t('chlCorrect'));
    fireEvent.press(screen.getByRole('checkbox', { name: t('chlReasonDuplicate') }));
    await press(t('chlVoid'));
    // Voiding cannot be undone, so it takes a second press.
    expect(sent('gym_referral_command_v1')).toEqual([]);
    await press(t('chlVoidConfirm'));
    expect(sent('gym_referral_command_v1')[0]).toMatchObject({
      kind: 'referral.correct',
      payload: { referralId: referral().id, action: 'void', reason: 'duplicate' },
    });
  });

  it('moves a referral to another code with a reason', async () => {
    gymState.role = 'owner';
    register();
    answer({
      gym_referrals_v1: { referrals: [referral()] },
      gym_referral_command_v1: {
        referralId: referral().id,
        action: 'reassign',
        replacementId: '00000000-0000-4000-8000-000000000001',
      },
    });
    await show(<StaffReferralsScreen />);
    await press(t('chlCorrect'));
    fireEvent.changeText(screen.getByLabelText(t('chlNewCodeLabel')), 'KJHGF-EDCBA');
    await press(t('chlReassign'));
    expect(sent('gym_referral_command_v1')[0]).toMatchObject({
      kind: 'referral.correct',
      payload: {
        referralId: referral().id,
        action: 'reassign',
        reason: 'wrong_code',
        code: 'KJHGFEDCBA',
        replacementId: expect.any(String),
      },
    });
  });

  it('offers no correction on a voided referral, and says when there are none', async () => {
    gymState.role = 'owner';
    register();
    answer({ gym_referrals_v1: { referrals: [referral({ voided: true })] } });
    const view = await show(<StaffReferralsScreen />);
    expect(screen.getByText(t('chlVoided'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('chlCorrect') })).toBeNull();
    view.unmount();
    answer({ gym_referrals_v1: { referrals: [] } });
    await show(<StaffReferralsScreen />);
    expect(words()).toContain(t('chlReferralsNone'));
  });
});

describe.each(['en', 'hi'] as const)('staff referrals in %s', (locale) => {
  it.each(schemes)(
    'draws the record form, the list and the correction sheet (%s)',
    async (scheme) => {
      gymState.role = 'owner';
      register();
      answer({ gym_referrals_v1: { referrals: [referral()] } });
      await show(<StaffReferralsScreen />, { scheme, locale });
      expect(screen.getByRole('header', { name: t('chlReferrals') })).toBeTruthy();
      expect(screen.getByLabelText(t('chlCodeLabel'))).toBeTruthy();
      expect(
        screen.getByText(tf('chlReferredBy', { name: 'Ravi Nair', by: 'Asha Verma' })),
      ).toBeTruthy();
      await press(t('chlCorrect'));
      expect(screen.getByRole('checkbox', { name: t('chlReasonWrongCode') })).toBeTruthy();
      expect(screen.getByLabelText(t('chlNewCodeLabel'))).toBeTruthy();
    },
  );
});

describe('referral recording and failures', () => {
  const recorded = {
    referralId: '00000000-0000-4000-8000-000000000001',
    memberId: OTHER,
    stage: 'lead',
  };
  const lost = { refused: { message: 'TypeError: Network request failed', code: '' } };

  it('keeps one referral id for one ask, and takes another for the next code', async () => {
    gymState.role = 'front_desk';
    register();
    const answers = [lost, lost, recorded];
    answer({ gym_referral_command_v1: () => answers.shift() });
    await show(<StaffReferralsScreen />);
    await fillRecord();
    await press(t('chlRecord'));
    await press(t('chlRecord'));
    fireEvent.changeText(screen.getByLabelText(t('chlCodeLabel')), 'KJHGF-EDCBA');
    await press(t('chlRecord'));
    const ids = sent('gym_referral_command_v1').map((c) => c.payload.referralId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[1]);
  });

  it('forgets the chosen person when the search changes', async () => {
    gymState.role = 'front_desk';
    register();
    answer({});
    await show(<StaffReferralsScreen />);
    await fillRecord();
    fireEvent.changeText(screen.getByLabelText(t('chlFindMember')), 'As');
    await settle();
    expect(screen.getByRole('button', { name: t('chlRecord') })).toBeDisabled();
  });

  it('refuses a badly shaped code when moving a referral', async () => {
    gymState.role = 'owner';
    register();
    answer({ gym_referrals_v1: { referrals: [referral()] } });
    await show(<StaffReferralsScreen />);
    await press(t('chlCorrect'));
    fireEvent.changeText(screen.getByLabelText(t('chlNewCodeLabel')), 'short');
    await press(t('chlReassign'));
    expect(screen.getByText(t('chlErrCodeShape'))).toBeTruthy();
    expect(sent('gym_referral_command_v1')).toEqual([]);
  });

  it('reads the list again when a referral turns out to be voided already', async () => {
    gymState.role = 'owner';
    register();
    let voided = false;
    answer({
      gym_referrals_v1: () => ({ referrals: [referral({ voided })] }),
      gym_referral_command_v1: () => {
        voided = true;
        return { refused: { message: 'x', code: 'PT422', hint: 'referral_voided' } };
      },
    });
    await show(<StaffReferralsScreen />);
    await press(t('chlCorrect'));
    await press(t('chlVoid'));
    await press(t('chlVoidConfirm'));
    expect(screen.getByText(t('chlVoided'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('chlCorrect') })).toBeNull();
  });

  it.each([
    ['the member’s own', <ReferScreen key="m" />, 'member', 'gym_my_referrals_v1'],
    ['the staff list', <StaffReferralsScreen key="s" />, 'owner', 'gym_referrals_v1'],
  ] as const)('shows a failed read of %s with a way to try again', async (_, el, role, rpc) => {
    gymState.role = role;
    answer({ [rpc]: { refused: { message: 'boom', code: 'XX000' } } });
    await show(el);
    expect(screen.getByRole('button', { name: t('tryAgain') })).toBeTruthy();
  });

  it('shows an answer that breaks the contract as an error, not as a screen', async () => {
    answer({ gym_my_referrals_v1: { ...mine(), phone: '+916000000101' } });
    await show(<ReferScreen />);
    expect(screen.getByRole('button', { name: t('tryAgain') })).toBeTruthy();
    expect(screen.queryByText('ABCDE-FGHJK')).toBeNull();
  });
});
