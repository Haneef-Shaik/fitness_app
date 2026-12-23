import { useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { referralCommand } from '@/data/gym-challenges-api';
import { listMembers } from '@/data/gym-api';
import { ErrorLine } from '@/features/gym/challenges/ErrorLine';
import { useCommand } from '@/features/gym/challenges/use-command';
import { LoadGate, useLoad } from '@/features/gym/screens/use-load';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Card, Field, ListRow } from '@/ui';
import { typedCode } from './referral-code';

const MATCHES_SHOWN = 8;

interface Picked {
  readonly id: string;
  readonly name: string;
  readonly number: number;
}

function Matches({
  gymId,
  term,
  onPick,
}: {
  readonly gymId: string;
  readonly term: string;
  readonly onPick: (member: Picked) => void;
}) {
  const { state, reload } = useLoad(() => listMembers(gymId, term, 0), [gymId, term]);
  return (
    <LoadGate state={state} onRetry={reload}>
      {({ members }) =>
        members.length === 0 ? (
          <AppText tone="muted">{t('chlNoMatch')}</AppText>
        ) : (
          members
            .slice(0, MATCHES_SHOWN)
            .map((member) => (
              <ListRow
                key={member.id}
                title={tf('chlMemberPick', { name: member.name, number: member.number })}
                onPress={() => onPick(member)}
              />
            ))
        )
      }
    </LoadGate>
  );
}

/** Any staff role records who a code brought: the code, and the new person's own register entry. No phone is typed here. */
export function RecordReferral({
  gymId,
  onRecorded,
}: {
  readonly gymId: string;
  readonly onRecorded: () => void;
}) {
  const command = useCommand();
  // One referral id for each code and person asked for: the same ask again is the same referral, another one never collides.
  const referralIds = useRef(new Map<string, string>());
  const [code, setCode] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [refusal, setRefusal] = useState<CopyKey | null>(null);
  const [recorded, setRecorded] = useState(false);
  const term = search.trim();
  const edited = () => {
    setRefusal(null);
    setRecorded(false);
    command.clear();
  };

  async function record() {
    const clean = typedCode(code);
    if (clean === null) {
      setRefusal('chlErrCodeShape');
      return;
    }
    if (!picked) return;
    const asked = `${clean}:${picked.id}`;
    const referralId = referralIds.current.get(asked) ?? Crypto.randomUUID();
    referralIds.current.set(asked, referralId);
    const payload = { referralId, code: clean, memberId: picked.id };
    const done = await command.run(JSON.stringify(payload), (id) =>
      referralCommand({ id, gymId, kind: 'referral.record', payload }),
    );
    if (!done) return;
    referralIds.current.delete(asked);
    setCode('');
    setSearch('');
    setPicked(null);
    setRecorded(true);
    onRecorded();
  }

  return (
    <Card>
      <AppText variant="title" accessibilityRole="header">
        {t('chlRecordTitle')}
      </AppText>
      <AppText tone="muted">{t('chlRecordHint')}</AppText>
      <Field
        label={t('chlCodeLabel')}
        value={code}
        autoCapitalize="characters"
        autoCorrect={false}
        onChangeText={(next) => {
          edited();
          setCode(next);
        }}
      />
      <Field
        label={t('chlFindMember')}
        value={search}
        autoCorrect={false}
        onChangeText={(next) => {
          edited();
          setPicked(null);
          setSearch(next);
        }}
      />
      {picked ? (
        <ListRow title={tf('chlMemberPick', { name: picked.name, number: picked.number })} />
      ) : (
        term.length >= 2 && <Matches gymId={gymId} term={term} onPick={setPicked} />
      )}
      <ErrorLine copyKey={refusal ?? command.error} />
      {recorded && (
        <AppText tone="accent" accessibilityLiveRegion="polite">
          {t('chlRecorded')}
        </AppText>
      )}
      <AppButton
        label={t('chlRecord')}
        disabled={!picked}
        loading={command.busy}
        onPress={() => void record()}
      />
    </Card>
  );
}
