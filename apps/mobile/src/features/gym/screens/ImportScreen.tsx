import { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { GYM_IMPORT_COLUMNS } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Choice, Field, Header, Screen } from '@/ui';
import { useGym } from '../GymProvider';
import { rowErrorKey } from '../import/row-errors';
import { nativePicker } from '../import/native-picker';
import { useImport, type ImportMode, type ImportPreview } from '../import/use-import';

const PAGE = 50;
type Filter = 'all' | 'error' | 'duplicate' | 'ready';
const FILTERS: readonly {
  id: Filter;
  label:
    | 'ownImportFilterAll'
    | 'ownImportFilterErrors'
    | 'ownImportFilterDuplicates'
    | 'ownImportFilterReady';
}[] = [
  { id: 'all', label: 'ownImportFilterAll' },
  { id: 'error', label: 'ownImportFilterErrors' },
  { id: 'duplicate', label: 'ownImportFilterDuplicates' },
  { id: 'ready', label: 'ownImportFilterReady' },
];

const inFilter = (status: string, filter: Filter) =>
  filter === 'all' ||
  (filter === 'ready' ? status === 'valid' || status === 'update' : status === filter);

function PreviewRow({
  row,
  selected,
  onToggle,
}: {
  row: ImportPreview['rows'][number];
  selected: boolean;
  onToggle: (row: number) => void;
}) {
  const name = typeof row.normalized.name === 'string' ? row.normalized.name : '';
  // The number the server will save (it adds +91): shown so a reshaped phone is never a surprise.
  const phone = typeof row.normalized.phone === 'string' ? row.normalized.phone : '';
  const canSelect = row.status !== 'error';
  return (
    <Card>
      <AppText variant="title">{`${tf('ownImportRow', { row: row.row })} · ${name}`}</AppText>
      {phone !== '' && (
        <AppText variant="caption" tone="muted">
          {tf('ownImportRowPhone', { phone })}
        </AppText>
      )}
      {row.errors.map((code) => (
        <AppText key={code} tone="error">
          {t(rowErrorKey(code))}
        </AppText>
      ))}
      {row.warnings.map((code) => (
        <AppText key={code} tone="muted">
          {t(rowErrorKey(code))}
        </AppText>
      ))}
      {row.status === 'duplicate' && (
        <AppText tone="muted">{t('ownImportReviewDuplicate')}</AppText>
      )}
      {canSelect && (
        <Choice label={t('selected')} selected={selected} onPress={() => onToggle(row.row)} />
      )}
    </Card>
  );
}

/** O-06: import a member list. Check first (nothing is saved), choose the rows, then save exactly those. */
export function ImportScreen() {
  const { gym } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  const flow = useImport(gym.id, nativePicker);
  const [text, setText] = useState('');
  const [pasting, setPasting] = useState(false);
  const [mode, setMode] = useState<ImportMode>('create');
  const [filter, setFilter] = useState<Filter>('all');
  const [shown, setShown] = useState(PAGE);
  const [confirmed, setConfirmed] = useState(false);
  const { preview, selection, result, problem } = flow;
  // A new file starts from nothing: the confirmation, the filter and the page do not carry over from the last one.
  const restart = () => {
    flow.reset();
    setConfirmed(false);
    setFilter('all');
    setShown(PAGE);
  };
  const visible = useMemo(
    () => (preview ? preview.rows.filter((r) => inFilter(r.status, filter)) : []),
    [preview, filter],
  );
  const problemText = problem
    ? problem.row === undefined
      ? t(problem.key)
      : tf(problem.key, { row: problem.row })
    : null;

  if (result) {
    return (
      <Screen>
        <Header title={t('ownImportDoneTitle')} back />
        <Card>
          <AppText variant="title">
            {tf('ownImportDone', {
              saved: result.saved,
              updated: result.updated,
              skipped: result.skipped,
              errors: result.errors,
            })}
          </AppText>
        </Card>
        <AppButton
          label={t('ownImportOpenRegister')}
          onPress={() =>
            router.replace({ pathname: '/gym/[gymId]/members', params: { gymId: gym.id } })
          }
        />
        <AppButton label={t('ownImportAnother')} variant="secondary" onPress={restart} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title={t('ownImportTitle')} back />
      {!preview ? (
        <>
          <AppText tone="muted">{t('ownImportIntro')}</AppText>
          <AppText variant="caption" tone="muted">
            {tf('ownImportTemplate', { columns: GYM_IMPORT_COLUMNS.join(', ') })}
          </AppText>
          <View style={{ gap: theme.spacing.sm }}>
            <Choice
              label={t('ownImportModeCreate')}
              selected={mode === 'create'}
              onPress={() => setMode('create')}
            />
            <Choice
              label={t('ownImportModeUpdate')}
              selected={mode === 'create_update'}
              onPress={() => setMode('create_update')}
            />
          </View>
          {pasting ? (
            <>
              <Field
                label={t('ownImportPaste')}
                value={text}
                onChangeText={setText}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
              />
              {problemText && <Banner kind="error" message={problemText} />}
              <AppButton
                label={t(flow.busy ? 'ownImportChecking' : 'ownImportCheck')}
                loading={flow.busy}
                disabled={text.trim() === ''}
                onPress={() => {
                  void flow.check(text, mode);
                }}
              />
              <AppButton
                label={t('ownImportPickInstead')}
                variant="outline"
                onPress={() => setPasting(false)}
              />
            </>
          ) : (
            <>
              {problemText && <Banner kind="error" message={problemText} />}
              <AppButton
                label={t(flow.busy ? 'ownImportReading' : 'ownImportPick')}
                loading={flow.busy}
                onPress={() => {
                  void flow.checkFile(mode);
                }}
              />
              <AppButton
                label={t('ownImportPasteInstead')}
                variant="outline"
                onPress={() => setPasting(true)}
              />
            </>
          )}
        </>
      ) : (
        <>
          <Card tone="high">
            <AppText variant="title">{tf('ownImportSummary', { ...preview.summary })}</AppText>
            {preview.summary.updates > 0 && (
              <AppText tone="muted">
                {tf('ownImportUpdates', { updates: preview.summary.updates })}
              </AppText>
            )}
            {flow.ignored.length > 0 && (
              <AppText variant="caption" tone="muted">
                {tf('ownImportIgnored', { columns: flow.ignored.join(', ') })}
              </AppText>
            )}
          </Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
            {FILTERS.map((f) => (
              <Choice
                key={f.id}
                label={t(f.label)}
                selected={filter === f.id}
                onPress={() => {
                  setFilter(f.id);
                  setShown(PAGE);
                }}
              />
            ))}
          </View>
          <AppButton
            label={t('ownImportSelectReady')}
            variant="secondary"
            onPress={flow.selectReady}
          />
          {visible.slice(0, shown).map((row) => (
            <PreviewRow
              key={row.row}
              row={row}
              selected={selection.selected.includes(row.row)}
              onToggle={flow.toggle}
            />
          ))}
          {visible.length > shown && (
            <AppButton
              label={t('ownImportShowMore')}
              variant="outline"
              onPress={() => setShown((n) => n + PAGE)}
            />
          )}
          <AppText>{tf('ownImportSelected', { count: selection.selected.length })}</AppText>
          <Choice
            label={t('ownImportNotice')}
            selected={confirmed}
            onPress={() => setConfirmed((c) => !c)}
          />
          {problemText && <Banner kind="error" message={problemText} />}
          <AppButton
            label={tf('ownImportCommit', { count: selection.selected.length })}
            loading={flow.busy}
            disabled={!confirmed || selection.selected.length === 0}
            onPress={() => {
              void flow.commit();
            }}
          />
          <AppButton label={t('cancel')} variant="outline" onPress={restart} />
        </>
      )}
    </Screen>
  );
}
