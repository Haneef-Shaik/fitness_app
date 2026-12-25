import { useState } from 'react';
import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Field, Header, Screen } from '@/ui';
import {
  CATEGORIES_KEY,
  categoryLabel,
  changeCategories,
  readCategories,
  type CategoryChange,
} from './food-categories';
import { IconButton } from './IconButton';

/** One meal: its name, and the four things that can be done to it. */
function MealRow({
  name,
  first,
  last,
  onMove,
  onRename,
  onRemove,
}: {
  readonly name: string;
  readonly first: boolean;
  readonly last: boolean;
  readonly onMove: (by: -1 | 1) => void;
  readonly onRename: () => void;
  readonly onRemove: () => void;
}) {
  const { theme } = useTheme();
  const label = categoryLabel(name);
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        paddingLeft: theme.spacing.lg,
        paddingRight: theme.spacing.xs,
        paddingVertical: theme.spacing.xs,
        borderRadius: theme.radius.list,
        backgroundColor: theme.colors.surfaceContainer,
      }}
    >
      <AppText variant="titleMedium" style={{ flexGrow: 1, flexShrink: 1, flexBasis: '25%' }}>
        {label}
      </AppText>
      <View style={{ flexDirection: 'row' }}>
        <IconButton
          icon="expand_more"
          flip
          filled={false}
          label={tf('foodCategoryUp', { name: label })}
          disabled={first}
          onPress={() => onMove(-1)}
        />
        <IconButton
          icon="expand_more"
          filled={false}
          label={tf('foodCategoryDown', { name: label })}
          disabled={last}
          onPress={() => onMove(1)}
        />
        <IconButton
          icon="edit"
          filled={false}
          label={tf('foodCategoryRename', { name: label })}
          onPress={onRename}
        />
        <IconButton
          icon="delete"
          filled={false}
          label={tf('foodCategoryRemove', { name: label })}
          onPress={onRemove}
        />
      </View>
    </View>
  );
}

function RenameRow({
  name,
  onSave,
  onCancel,
}: {
  readonly name: string;
  readonly onSave: (name: string) => void;
  readonly onCancel: () => void;
}) {
  const [text, setText] = useState(categoryLabel(name));
  return (
    <Card>
      <Field label={t('foodCategoryName')} value={text} onChangeText={setText} />
      <AppButton label={t('save')} onPress={() => onSave(text)} />
      <AppButton label={t('cancel')} variant="outline" onPress={onCancel} />
    </Card>
  );
}

/**
 * H-16 Edit meals: add, rename, reorder and remove. A meal item keeps the category it was logged under, so history is
 * never rewritten. There is no category table on the server yet: the list is saved in this device's local cache.
 */
export function CategoriesScreen() {
  const { drafts, store } = useMember();
  const { theme } = useTheme();
  const list = readCategories(drafts);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  /** What Undo puts back after a removal. */
  const [removed, setRemoved] = useState<{ name: string; list: string[] } | null>(null);

  async function save(next: string[]): Promise<boolean> {
    setError('');
    setMessage('');
    setRemoved(null);
    try {
      await store.saveDraft(CATEGORIES_KEY, next);
      return true;
    } catch {
      setError(t('saveFailedDraft'));
      return false;
    }
  }

  async function apply(change: CategoryChange) {
    const next = changeCategories(list, change);
    if (change.kind === 'remove' && next.length === list.length) {
      setMessage(t('foodCategoryLast'));
      return;
    }
    if (next.length === list.length && next.every((c, i) => c === list[i])) return;
    if (!(await save(next))) return;
    if (change.kind === 'remove') setRemoved({ name: change.name, list });
    if (change.kind === 'add') setAdding('');
    if (change.kind === 'rename') setRenaming(null);
  }

  return (
    <Screen>
      <Header title={t('foodCategoriesTitle')} back />
      <View style={{ gap: theme.spacing.sm }}>
        <AppText tone="muted">{t('foodCategoriesBody')}</AppText>
        <AppText tone="muted">{t('foodCategoriesLocal')}</AppText>
      </View>
      <View style={{ gap: theme.spacing.sm }}>
        {list.map((name, index) =>
          renaming === name ? (
            <RenameRow
              key={name}
              name={name}
              onSave={(to) => void apply({ kind: 'rename', from: name, name: to })}
              onCancel={() => setRenaming(null)}
            />
          ) : (
            <MealRow
              key={name}
              name={name}
              first={index === 0}
              last={index === list.length - 1}
              onMove={(by) => void apply({ kind: 'move', name, by })}
              onRename={() => setRenaming(name)}
              onRemove={() => void apply({ kind: 'remove', name })}
            />
          ),
        )}
      </View>
      {removed && (
        <Banner
          kind="success"
          message={tf('foodCategoryRemoved', { name: categoryLabel(removed.name) })}
          actionLabel={t('undo')}
          onAction={() => void save(removed.list)}
        />
      )}
      {!!message && (
        <AppText tone="muted" accessibilityLiveRegion="polite">
          {message}
        </AppText>
      )}
      <Field label={t('foodCategoryNew')} value={adding} onChangeText={setAdding} />
      <AppButton
        label={t('foodCategoryAdd')}
        variant="secondary"
        icon="add"
        disabled={!adding.trim()}
        onPress={() => void apply({ kind: 'add', name: adding })}
      />
      {!!error && (
        <AppText tone="error" accessibilityRole="alert">
          {error}
        </AppText>
      )}
    </Screen>
  );
}
