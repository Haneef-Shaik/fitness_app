import { useRef, useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { visitImportResultSchema } from '@fitlog/domain';
import { gymCommand } from '@/data/gym-api';
import { previewVisitImport, type ImportPreview } from '@/data/gym-visits-api';
import { t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Field, Header, Screen } from '@/ui';
import { Disclosure } from '../Disclosure';
import { useGym } from '../GymProvider';
import { nativePicker } from '../import/native-picker';
import { pickVisitFile } from './pick-visit-file';
import type { VisitFileProblem, VisitFileRow } from './visit-file';

const DEVICE = /^[A-Za-z0-9._-]{1,60}$/;
const PROBLEM: Readonly<Record<VisitFileProblem, CopyKey>> = {
  unsupportedType: 'visitImportProblemUnsupported',
  empty: 'visitImportProblemEmpty',
  tooLarge: 'visitImportProblemTooLarge',
  unreadable: 'visitImportProblemUnreadable',
  missingColumns: 'visitImportProblemMissing',
  tooManyRows: 'visitImportProblemRows',
  coordinates: 'visitImportProblemCoordinates',
};

interface Staged {
  readonly deviceId: string;
  readonly rows: readonly VisitFileRow['row'][];
  readonly setAside: number;
  readonly counts: ImportPreview['counts'];
  /** One operation for this file: a retry of the same press is a replay on the server, never a second import. */
  readonly operation: string;
}

/** What a file can hold besides new visits. A line is shown only when there is something to say. */
const EXCEPTIONS: readonly { readonly key: CopyKey; readonly of: (s: Staged) => number }[] = [
  { key: 'visitImportSameDay', of: (s) => s.counts.sameDay },
  { key: 'visitImportDuplicate', of: (s) => s.counts.duplicateEvent },
  { key: 'visitImportUnknown', of: (s) => s.counts.unknownMember },
  {
    key: 'visitImportInvalid',
    of: (s) => s.counts.invalidRow + s.counts.invalidTime + s.counts.futureTime,
  },
  { key: 'visitImportSetAside', of: (s) => s.setAside },
];

/**
 * O-13: imports a door or fingerprint device's CSV (owner and manager). The file is read on the phone and never kept; the server
 * previews what it would do (new visits, a second visit on a day, events it already has, unknown member numbers) before anything
 * is stored. Imported visits count as confirmed by the gym. Only counts are shown afterwards, never a row of the file.
 */
export function VisitImportScreen() {
  const { gym } = useGym();
  const { theme } = useTheme();
  const [device, setDevice] = useState('');
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [done, setDone] = useState<{ created: number; counted: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  async function exclusive(step: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await step();
    } catch {
      // The words of an error could quote the file, so none of them are shown.
      setProblem('visitImportFailed');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const choose = () =>
    exclusive(async () => {
      const deviceId = device.trim();
      if (!DEVICE.test(deviceId)) {
        setProblem('visitImportDeviceBad');
        return;
      }
      setStaged(null);
      setDone(null);
      const picked = await pickVisitFile(nativePicker, gym.timezone);
      if (picked.kind === 'cancelled') return;
      if (!picked.result.ok) {
        setProblem(PROBLEM[picked.result.problem]);
        return;
      }
      const rows = picked.result.rows.map((r) => r.row);
      const preview = await previewVisitImport(gym.id, deviceId, rows);
      setStaged({
        deviceId,
        rows,
        setAside: picked.result.issues.length,
        counts: preview.counts,
        operation: Crypto.randomUUID(),
      });
    });

  const confirm = () =>
    exclusive(async () => {
      if (staged === null) return;
      const result = visitImportResultSchema.parse(
        await gymCommand(
          gym.id,
          'visit.import',
          { deviceId: staged.deviceId, rows: staged.rows },
          staged.operation,
        ),
      );
      setDone({ created: result.created, counted: result.counted });
      setStaged(null);
    });

  const toCreate = staged === null ? 0 : staged.counts.new + staged.counts.sameDay;
  return (
    <Screen>
      <Header title={t('visitImportTitle')} back />
      <AppText>{t('visitImportIntro')}</AppText>
      <Field
        label={t('visitImportDeviceLabel')}
        value={device}
        onChangeText={setDevice}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <AppText variant="caption" tone="muted">
        {t('visitImportDeviceHint')}
      </AppText>
      <Disclosure
        title={t('ownImportColumnsTitle')}
        needed={problem === 'visitImportProblemMissing'}
      >
        <AppText>{t('visitImportColumns')}</AppText>
        <AppText tone="muted">{t('visitImportColumnsHelp')}</AppText>
      </Disclosure>
      {problem !== null && <Banner kind="error" message={t(problem)} />}
      {done !== null && <Banner kind="success" message={tf('visitImportDone', done)} />}
      <AppButton
        label={t('visitImportPick')}
        variant={staged === null ? 'primary' : 'secondary'}
        loading={busy && staged === null}
        onPress={() => void choose()}
      />
      {staged !== null && (
        <View style={{ gap: theme.spacing.md }}>
          <Card>
            <AppText variant="title">{t('visitImportPreviewTitle')}</AppText>
            <AppText>{tf('visitImportNew', { count: staged.counts.new })}</AppText>
            {EXCEPTIONS.map(({ key, of }) => {
              const count = of(staged);
              return count > 0 && <AppText key={key}>{tf(key, { count })}</AppText>;
            })}
          </Card>
          {toCreate > 0 && (
            <AppButton
              label={tf('visitImportConfirm', { count: toCreate })}
              loading={busy}
              onPress={() => void confirm()}
            />
          )}
        </View>
      )}
    </Screen>
  );
}
