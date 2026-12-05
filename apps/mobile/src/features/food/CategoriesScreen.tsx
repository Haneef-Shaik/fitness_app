import { useState } from 'react';
import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Chip, Field, Header, Screen } from '@/ui';
import {
  CATEGORIES_KEY,
  categoryLabel,
  changeCategories,
  readCategories,
  type CategoryChange,
} from './food-categories';

/**
 * H-16 Meal categories: add, rename, reorder and remove. A meal item keeps the category it was logged under, so history
 * is never rewritten. There is no category table on the server yet: the list is saved in this device's local cache.
 */
export function CategoriesScreen() {
  const { drafts, store } = useMember();
  const { theme } = useTheme();
  const list = readCategories(drafts);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState('');
  const [adding, setAdding] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function apply(change: CategoryChange) {
    setError('');
    setMessage('');
    const next = changeCategories(list, change);
    if (change.kind === 'remove' && next.length === list.length) {
      setMessage(t('foodCategoryLast'));
      return;
    }
    if (next.length === list.length && next.every((c, i) => c === list[i])) return;
    try {
      await store.saveDraft(CATEGORIES_KEY, next);
      setRenaming(null);
      setAdding('');
    } catch {
      setError(t('saveFailedDraft'));
    }
  }

  return (
    <Screen>
      <Header title={t('foodCategoriesTitle')} back />
      <AppText tone="muted">{t('foodCategoriesBody')}</AppText>
      <Banner kind="info" message={t('foodCategoriesLocal')} />
      <View style={{ gap: theme.spacing.md }}>
        {list.map((name) => (
          <Card key={name} tone="high">
            <AppText variant="titleMedium">{categoryLabel(name)}</AppText>
            {renaming === name ? (
              <>
                <Field label={t('foodCategoryName')} value={renameTo} onChangeText={setRenameTo} />
                <AppButton
                  label={t('save')}
                  onPress={() => void apply({ kind: 'rename', from: name, name: renameTo })}
                />
              </>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
                <Chip
                  label={tf('foodCategoryUp', { name: categoryLabel(name) })}
                  icon="arrow_back"
                  onPress={() => void apply({ kind: 'move', name, by: -1 })}
                />
                <Chip
                  label={tf('foodCategoryDown', { name: categoryLabel(name) })}
                  icon="arrow_forward"
                  onPress={() => void apply({ kind: 'move', name, by: 1 })}
                />
                <Chip
                  label={tf('foodCategoryRename', { name: categoryLabel(name) })}
                  icon="edit"
                  onPress={() => {
                    setRenaming(name);
                    setRenameTo(categoryLabel(name));
                  }}
                />
                <Chip
                  label={tf('foodCategoryRemove', { name: categoryLabel(name) })}
                  icon="delete"
                  onPress={() => void apply({ kind: 'remove', name })}
                />
              </View>
            )}
          </Card>
        ))}
      </View>
      <Field label={t('foodCategoryNew')} value={adding} onChangeText={setAdding} />
      <AppButton
        label={t('foodCategoryAdd')}
        variant="secondary"
        icon="add"
        onPress={() => void apply({ kind: 'add', name: adding })}
      />
      {!!message && <AppText tone="muted">{message}</AppText>}
      {!!error && (
        <AppText tone="error" accessibilityRole="alert">
          {error}
        </AppText>
      )}
    </Screen>
  );
}
