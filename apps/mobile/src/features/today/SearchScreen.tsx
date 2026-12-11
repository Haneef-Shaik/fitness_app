import { useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice, Field, Header, ListRow, Screen, StatePanel } from '@/ui';
import { SEARCH_SCOPES, searchLocal, type SearchScope } from './search-model';

const SCOPE_LABEL: Record<SearchScope, CopyKey> = {
  all: 'searchAll',
  exercises: 'searchExercises',
  foods: 'searchFoods',
  sessions: 'searchSessions',
};

/** B-05 global search: the member's exercises, foods and finished workouts on this phone, grouped by kind. */
export function SearchScreen() {
  const { data, store } = useMember();
  const { theme } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const found = searchLocal(data, query, scope);
  const total = found.exercises.length + found.foods.length + found.sessions.length;
  const group = (title: CopyKey, rows: ReactNode[]) =>
    rows.length > 0 && (
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="label" tone="muted">
          {t(title)}
        </AppText>
        {rows}
      </View>
    );
  return (
    <Screen>
      <Header title={t('searchLabel')} back />
      <Field
        label={t('searchLabel')}
        value={query}
        onChangeText={setQuery}
        autoFocus
        autoCorrect={false}
        returnKeyType="search"
      />
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {SEARCH_SCOPES.map((s) => (
          <Choice
            key={s}
            label={t(SCOPE_LABEL[s])}
            selected={scope === s}
            onPress={() => setScope(s)}
          />
        ))}
      </View>
      {!query.trim() ? (
        <StatePanel
          kind="empty"
          icon="search"
          title={t('searchPrompt')}
          body={t('searchPromptBody')}
        />
      ) : total === 0 ? (
        <StatePanel
          kind="empty"
          icon="search"
          title={tf('searchNone', { query: query.trim() })}
          body={t('searchNoneBody')}
        />
      ) : (
        <>
          {group(
            'searchExercises',
            found.exercises.map((e) => (
              <ListRow
                key={e.id}
                title={e.name}
                supporting={e.primaryMuscles.join(', ')}
                onPress={() => {
                  void store
                    .saveDraft('exercise-detail', e)
                    .then(() => router.push('/exercise-detail'));
                }}
              />
            )),
          )}
          {group(
            'searchFoods',
            found.foods.map((f) => (
              <ListRow
                key={`${f.id}:${f.version}`}
                title={f.name}
                {...(f.brand ? { supporting: f.brand } : {})}
                onPress={() => router.push('/food-search')}
              />
            )),
          )}
          {group(
            'searchSessions',
            found.sessions.map((s) => (
              <ListRow
                key={s.id}
                title={s.name}
                supporting={formatDate(s.localDate)}
                onPress={() => router.push('/history')}
              />
            )),
          )}
        </>
      )}
    </Screen>
  );
}
