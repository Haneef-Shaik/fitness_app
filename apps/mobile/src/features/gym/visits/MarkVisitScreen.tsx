import { useState } from 'react';
import { t } from '@/lib/i18n';
import { Header, Screen } from '@/ui';
import { MemberPicker, type PickedMember } from '../member/MemberPicker';
import { MarkResult } from './MarkResult';
import { useMarkVisit } from './use-mark-visit';

/**
 * Marks visits one after another (PRD 15.1): search, tap a name, and it is done. The mark is saved on this phone first, with the
 * time of the tap, and goes to the gym when there is a connection; the server checks the staff role again then. A member marked
 * today says so and cannot be marked twice.
 */
export function MarkVisitScreen() {
  const marking = useMarkVisit();
  const [last, setLast] = useState<PickedMember | null>(null);
  return (
    <Screen>
      <Header title={t('deskWhoIsHere')} back />
      {last !== null && (
        <MarkResult mark={marking.markOf(last.id)} name={last.name} problem={marking.problem} />
      )}
      <MemberPicker
        doneWords={(memberId) => (marking.isMarked(memberId) ? t('deskHereToday') : null)}
        onPick={(member) => {
          setLast(member);
          void marking.mark(member.id, member.source);
        }}
      />
    </Screen>
  );
}
