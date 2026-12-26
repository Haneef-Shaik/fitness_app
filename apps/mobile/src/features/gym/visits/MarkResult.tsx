import type { GymOperation } from '@/data/gym-outbox';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { Banner } from '@/ui';
import { refusalKey } from './visit-refusal';

/** What became of a mark, where it was made: waiting on this phone, held by the gym, or refused and why. */
export function MarkResult(props: {
  readonly mark: GymOperation | null;
  readonly name: string;
  readonly problem: CopyKey | null;
}) {
  const { mark, name, problem } = props;
  if (problem !== null) return <Banner kind="error" message={t(problem)} />;
  if (mark === null) return null;
  if (mark.status === 'confirmed')
    return <Banner kind="success" message={tf('deskVisitDone', { name })} />;
  if (mark.status === 'pending')
    return <Banner kind="offline" title={name} message={t('deskVisitWaiting')} />;
  return <Banner kind="error" title={name} message={t(refusalKey(mark))} />;
}
