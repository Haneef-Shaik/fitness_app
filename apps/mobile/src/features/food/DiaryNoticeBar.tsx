import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { View } from 'react-native';
import type { Operation } from '@fitlog/domain';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { Banner, Chip } from '@/ui';
import { useAnnouncement } from '@/ui/useAnnouncement';
import {
  clearDiaryNotice,
  holdDiaryNotice,
  isCurrentDiaryNotice,
  NOTICE_MS,
  showDiaryNotice,
  useDiaryNotice,
  type DiaryNotice,
} from './diary-notice';
import { categoryLabel } from './food-categories';
import { failureText, mealStateOperation, submitFoodOperation } from './food-commands';

const BESIDE_UNDO_MAX_SCALE = 1.3;

function messageOf(notice: DiaryNotice): string {
  if (notice.kind === 'added') return tf('foodAdded', { category: categoryLabel(notice.category) });
  if (notice.kind === 'moved')
    return tf('foodMovedTo', { category: categoryLabel(notice.category) });
  if (notice.kind === 'undoFailed') return notice.text;
  if (notice.kind === 'removed') return tf('foodItemDeleted', { name: notice.name });
  return tf('foodCopiedTo', { date: formatDate(notice.date, 'weekdayDayMonth') });
}

/**
 * Says what was just added or copied, over the bottom of the diary or a meal, with Undo and a way to add the next food. It
 * floats because the member comes back to a page scrolled anywhere. It never blocks the page and leaves by itself.
 */
export function DiaryNoticeBar() {
  const { profile } = useMember();
  const notice = useDiaryNotice(profile.id);
  const [focused, setFocused] = useState(false);
  // The diary stays mounted under a meal: only the one in front speaks and shows it.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return focused && notice ? <Bar key={keyOf(notice)} notice={notice} /> : null;
}

const keyOf = (notice: DiaryNotice) => (notice.kind === 'added' ? notice.id : notice.kind);

function Bar({ notice }: { notice: DiaryNotice }) {
  const { data, profile, store } = useMember();
  const { theme, fontScale } = useTheme();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // Read at the press itself: two quick presses both see the state from before the first.
  const sending = useRef(false);
  const message = messageOf(notice);
  const failed = notice.kind === 'undoFailed';
  useAnnouncement(failed ? null : message);
  const waiting = busy || failed;
  useEffect(() => {
    // An undo that is running or has failed stays until it is dealt with.
    if (waiting) return;
    const timer = setTimeout(() => clearDiaryNotice(notice), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, waiting]);

  /** Deletes the item. The outcome is a notice of its own, so it is seen even when this bar has gone by then. */
  async function remove(send: Operation, name: string) {
    if (sending.current) return;
    sending.current = true;
    holdDiaryNotice(notice);
    setBusy(true);
    const about = { ownerId: notice.ownerId, date: notice.date, name };
    try {
      await submitFoodOperation(store, sendOperation, send);
      // Something added meanwhile keeps its own confirmation, with its Undo.
      if (isCurrentDiaryNotice(notice)) showDiaryNotice({ kind: 'removed', ...about });
    } catch (e) {
      showDiaryNotice({ kind: 'undoFailed', ...about, text: failureText(e), send });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  function undo(added: Extract<DiaryNotice, { kind: 'added' }>) {
    const item = data.meals.find((meal) => meal.id === added.id);
    // A meal item starts at revision 1, which is right even before the next sync has brought it here.
    const revision = item?.revision ?? 1;
    void remove(
      mealStateOperation('meal.delete', profile.id, Crypto.randomUUID(), added.id, revision),
      item?.label ?? t('foodUndoneItem'),
    );
  }
  const again = (added: Extract<DiaryNotice, { kind: 'added' }>) => {
    clearDiaryNotice(added);
    router.push({
      pathname: '/food-search',
      params: { category: added.category, date: added.date },
    });
  };

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}
    >
      <View
        pointerEvents="box-none"
        style={{
          width: '100%',
          maxWidth: theme.dimensions.contentMaxWidth,
          alignSelf: 'center',
          padding: theme.spacing.lg,
        }}
      >
        {notice.kind === 'undoFailed' ? (
          <Banner
            kind="error"
            message={message}
            actionLabel={t('retry')}
            onAction={() => void remove(notice.send, notice.name)}
            dismissLabel={t('close')}
            onDismiss={() => clearDiaryNotice(notice)}
            testID="diary-notice"
          />
        ) : (
          <View>
            <Banner
              kind="success"
              message={message}
              testID="diary-notice"
              {...(notice.kind === 'added'
                ? { actionLabel: t('undo'), onAction: () => undo(notice) }
                : {})}
            />
            {notice.kind === 'added' && !busy && (
              <View
                testID="diary-notice-again"
                style={
                  // Beside Undo while both fit; under the banner in large text, where they would overlap.
                  fontScale > BESIDE_UNDO_MAX_SCALE
                    ? { alignItems: 'flex-end', paddingTop: theme.spacing.sm }
                    : {
                        position: 'absolute',
                        right: theme.spacing.lg,
                        bottom: theme.spacing.lg,
                      }
                }
              >
                <Chip
                  label={t('foodAddAnother')}
                  icon="add"
                  tone="accent"
                  onPress={() => again(notice)}
                />
              </View>
            )}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}
