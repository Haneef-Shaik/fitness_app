import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { ImportState } from '@fitlog/domain';
import { formatNumber, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, Icon } from '@/ui';
import { previewEntries, type PreviewEntry } from './import-model';
import type { HistoryImportFlow } from './use-history-import';

const PAGE = 30;
const STATE_LABEL: Record<ImportState, CopyKey> = {
  new: 'impStateNew',
  overlap: 'impStateOverlap',
  changed: 'impStateChanged',
  same: 'impStateSame',
  deleted: 'impStateDeleted',
};
/** What needs a decision comes first; what cannot be chosen comes last. */
const ORDER: readonly ImportState[] = ['changed', 'overlap', 'new', 'same', 'deleted'];

function Item({
  entry,
  chosen,
  onToggle,
}: {
  entry: PreviewEntry;
  chosen: boolean;
  onToggle: (key: string) => void;
}) {
  const { theme } = useTheme();
  const open = entry.state !== 'same' && entry.state !== 'deleted';
  const state = t(STATE_LABEL[entry.state]);
  const body = (
    <Card tone={chosen ? 'high' : 'surface'}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        {open && (
          <Icon
            name={chosen ? 'check_box' : 'check_box_outline_blank'}
            role={chosen ? 'primary' : 'onSurfaceVariant'}
            size={theme.dimensions.icon}
          />
        )}
        <AppText variant="titleMedium" style={{ flex: 1 }}>
          {entry.title}
        </AppText>
      </View>
      <Chip label={state} tone={entry.state === 'new' ? 'accent' : 'neutral'} />
      {entry.saved ? (
        <>
          <AppText tone="muted">{tf('impSavedNow', { value: entry.saved })}</AppText>
          <AppText>{tf('impInFile', { value: entry.detail })}</AppText>
        </>
      ) : (
        <AppText tone="muted">{entry.detail}</AppText>
      )}
    </Card>
  );
  if (!open) return body;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={`${entry.title}, ${state}`}
      accessibilityState={{ checked: chosen }}
      onPress={() => onToggle(entry.key)}
    >
      {body}
    </Pressable>
  );
}

/** The server's answer, item by item. Nothing is saved until the button at the end. */
export function PreviewView({ flow }: { flow: HistoryImportFlow }) {
  const checked = flow.checked!;
  const [shown, setShown] = useState(PAGE);
  const entries = previewEntries(checked.payload, checked.preview, flow.weightUnit);
  const ordered = ORDER.flatMap((state) => entries.filter((e) => e.state === state));
  const count = (state: ImportState) =>
    formatNumber(entries.filter((e) => e.state === state).length);
  return (
    <>
      <Card tone="high">
        <AppText variant="title">
          {tf('impSummary', {
            new: count('new'),
            overlap: count('overlap'),
            changed: count('changed'),
            same: count('same'),
            deleted: count('deleted'),
          })}
        </AppText>
        <AppText tone="accent">{t('impNotSaved')}</AppText>
      </Card>
      {ordered.slice(0, shown).map((entry) => (
        <Item
          key={entry.key}
          entry={entry}
          chosen={checked.chosen.includes(entry.key)}
          onToggle={flow.toggle}
        />
      ))}
      {ordered.length > shown && (
        <AppButton
          label={t('impMore')}
          variant="outline"
          onPress={() => setShown((n) => n + PAGE)}
        />
      )}
      <AppButton
        label={tf('impCommit', { count: formatNumber(checked.chosen.length) })}
        size="logger"
        loading={flow.busy}
        disabled={checked.chosen.length === 0}
        onPress={() => void flow.commit()}
      />
      <AppButton label={t('impChange')} variant="outline" onPress={flow.edit} />
    </>
  );
}
