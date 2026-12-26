import { useRouter } from 'expo-router';
import { t, type CopyKey } from '@/lib/i18n';
import { AppButton } from '@/ui';
import { useGym } from '../GymProvider';
import type { MainAction } from './member-state';

type OpenAction = Exclude<MainAction, 'visit' | 'restore'>;
const OPENS = {
  start: { label: 'issueMembership', pathname: '/gym/[gymId]/membership' },
  renew: { label: 'ownMembersRenew', pathname: '/gym/[gymId]/renew' },
  request: { label: 'ownMembersRequest', pathname: '/gym/[gymId]/request' },
  payment: { label: 'recordPayment', pathname: '/gym/[gymId]/payment' },
} as const satisfies Record<OpenAction, { label: CopyKey; pathname: string }>;

/** The action the member's state asks for, large and first, with the other everyday ones under it. */
export function MemberMainActions(props: {
  readonly memberId: string;
  readonly main: MainAction;
  /** They have held a membership here, so a new one is a renewal. */
  readonly returning: boolean;
  /** The visit is already marked, here or on another phone. */
  readonly here: boolean;
  readonly saving: boolean;
  readonly onVisit: () => void;
  readonly onRestore: () => void;
}) {
  const { memberId, main, returning, here, saving, onVisit, onRestore } = props;
  const { gym, can } = useGym();
  const router = useRouter();
  const open = (action: OpenAction, variant: 'primary' | 'secondary') => (
    <AppButton
      key={action}
      label={t(action === 'request' && !returning ? 'deskAskMembership' : OPENS[action].label)}
      variant={variant}
      onPress={() =>
        router.push({ pathname: OPENS[action].pathname, params: { gymId: gym.id, memberId } })
      }
    />
  );
  const visit = (variant: 'primary' | 'secondary') => (
    <AppButton
      key="visit"
      label={t(here ? 'deskVisitMarked' : 'markVisit')}
      variant={here ? 'secondary' : variant}
      loading={saving}
      disabled={here}
      {...(here ? { icon: 'check' as const } : {})}
      onPress={onVisit}
    />
  );
  if (main === 'restore')
    return (
      <>
        <AppButton label={t('deskRestore')} onPress={onRestore} />
        {can('payment.record') && open('payment', 'secondary')}
      </>
    );
  return (
    <>
      {main === 'visit' ? visit('primary') : open(main, 'primary')}
      {main !== 'payment' && can('payment.record') && open('payment', 'secondary')}
      {main !== 'visit' && can('visit.mark') && visit('secondary')}
    </>
  );
}
