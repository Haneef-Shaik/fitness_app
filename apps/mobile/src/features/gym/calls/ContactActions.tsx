import { useState } from 'react';
import { t, tf } from '@/lib/i18n';
import { AppText, Banner } from '@/ui';
import { SideButton, SideButtons } from '../SideButtons';
import { contactTargets, openContact, type ContactTarget } from './contact';
import type { CallMember } from './calls-api';

/**
 * The call and chat buttons of one member. They exist only when the member may be contacted and has a number; there is no disabled
 * version. Opening an app happens in the press handler and nowhere else, and records nothing.
 */
export function ContactActions({
  member,
  contactAllowed,
}: {
  readonly member: CallMember | undefined;
  readonly contactAllowed: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (!contactAllowed) return <AppText tone="muted">{t('gymCallsOptedOut')}</AppText>;
  const targets = contactTargets({ contactAllowed, phone: member?.phone });
  if (!member || targets.length === 0)
    return <AppText tone="muted">{t('gymCallsNoPhone')}</AppText>;

  async function open(target: ContactTarget) {
    setFailed(false);
    if (!(await openContact(target))) setFailed(true);
  }

  return (
    <>
      <SideButtons>
        {targets.map((target) => (
          <SideButton
            key={target.channel}
            label={t(target.channel === 'chat' ? 'gymCallsChatShort' : 'gymCallsCallShort')}
            name={tf(target.channel === 'chat' ? 'gymCallsChat' : 'gymCallsCall', {
              name: member.name,
            })}
            onPress={() => {
              void open(target);
            }}
          />
        ))}
      </SideButtons>
      {failed && <Banner kind="error" message={t('gymCallsOpenFailed')} />}
    </>
  );
}
