import { useState } from 'react';
import { Image, Keyboard, View, useWindowDimensions } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Sheet } from '@/ui';
import { useKeyboardHeight } from '@/ui/keyboard';
import { NO_ANSWERS, type ReportAnswers } from './report-details';
import type { ReportDraft } from './report-payload';
import { ReportQuestions } from './ReportQuestions';

type Phase = 'writing' | 'sending' | 'failed' | 'sent';

export interface ReportSheetProps {
  draft: ReportDraft;
  onSend: (draft: ReportDraft, answers: ReportAnswers) => Promise<void>;
  onClose: () => void;
}

/** What went wrong, in the tester's words, with the picture they can check or leave out before it is sent. */
export function ReportSheet({ draft, onSend, onClose }: ReportSheetProps) {
  const {
    theme: { colors, dimensions, radius, spacing },
  } = useTheme();
  const { width, height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const [picture, setPicture] = useState(draft.screenshot);
  const [phase, setPhase] = useState<Phase>('writing');
  const sending = phase === 'sending';

  /** Not while it is being sent: a send that then failed would lose the report without a word. */
  const close = () => {
    if (!sending) onClose();
  };

  async function send() {
    // So that the answer, a failure above all, is not behind the keyboard.
    Keyboard.dismiss();
    setPhase('sending');
    try {
      await onSend({ ...draft, screenshot: picture }, answers);
      setPhase('sent');
    } catch {
      setPhase('failed');
    }
  }

  if (phase === 'sent') {
    return (
      <Sheet visible title={t('reportSentTitle')} closeLabel={t('reportDone')} onDismiss={onClose}>
        <AppText>{t('reportSentBody')}</AppText>
      </Sheet>
    );
  }
  return (
    <Sheet
      visible
      title={t('reportTitle')}
      closeLabel={t('reportCancel')}
      onDismiss={close}
      footer={
        <>
          {/* Not over the keyboard, where a small screen or large text needs the room for the field being typed in. */}
          {keyboard === 0 && (
            <>
              {phase === 'failed' && <Banner kind="error" message={t('reportFailed')} />}
              <AppText variant="caption" tone="muted">
                {t(picture === null ? 'reportCheckWords' : 'reportCheckPicture')}
              </AppText>
            </>
          )}
          <AppButton
            testID="report-send"
            label={t('reportSend')}
            onPress={() => void send()}
            disabled={answers.words.trim() === ''}
            loading={sending}
          />
          {/* The window is not resized by the keyboard, so the sheet makes the room itself (ui/keyboard.ts). */}
          <View style={{ height: keyboard }} />
        </>
      }
    >
      <ReportQuestions
        answers={answers}
        onChange={(changes) => setAnswers((now) => ({ ...now, ...changes }))}
        crashed={draft.failure !== undefined}
        disabled={sending}
      />
      {picture !== null && (
        <View style={{ gap: spacing.sm }}>
          <Image
            testID="report-picture"
            source={{ uri: `data:image/jpeg;base64,${picture}` }}
            accessibilityLabel={t('reportPictureLabel')}
            resizeMode="contain"
            style={{
              alignSelf: 'center',
              height: dimensions.previewMinHeight * 1.5,
              aspectRatio: width / height,
              borderRadius: radius.md,
              borderWidth: dimensions.border,
              borderColor: colors.outline,
            }}
          />
          <AppButton
            label={t('reportRemovePicture')}
            variant="outline"
            disabled={sending}
            onPress={() => setPicture(null)}
          />
        </View>
      )}
      <AppText variant="caption" tone="muted">
        {t(picture === null ? 'reportPrivacyWords' : 'reportPrivacyPicture')}
      </AppText>
    </Sheet>
  );
}
