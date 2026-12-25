import { useState } from 'react';
import { Image, View, useWindowDimensions } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Field, Sheet } from '@/ui';
import { useKeyboardHeight } from '@/ui/keyboard';
import { MAX_COMMENT, type ReportDraft } from './report-payload';

type Phase = 'writing' | 'sending' | 'failed' | 'sent';

export interface ReportSheetProps {
  draft: ReportDraft;
  onSend: (draft: ReportDraft, comment: string) => Promise<void>;
  onClose: () => void;
}

/** What went wrong, in the tester's words, with the picture they can check or leave out before it is sent. */
export function ReportSheet({ draft, onSend, onClose }: ReportSheetProps) {
  const {
    theme: { colors, dimensions, radius, spacing },
  } = useTheme();
  const { width, height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const [comment, setComment] = useState('');
  const [picture, setPicture] = useState(draft.screenshot);
  const [phase, setPhase] = useState<Phase>('writing');
  const sending = phase === 'sending';

  /** Not while it is being sent: a send that then failed would lose the report without a word. */
  const close = () => {
    if (!sending) onClose();
  };

  async function send() {
    setPhase('sending');
    try {
      await onSend({ ...draft, screenshot: picture }, comment);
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
    <Sheet visible title={t('reportTitle')} closeLabel={t('reportCancel')} onDismiss={close}>
      <Field
        testID="report-comment"
        label={t('reportCommentLabel')}
        placeholder={t('reportCommentHint')}
        value={comment}
        onChangeText={setComment}
        maxLength={MAX_COMMENT}
        editable={!sending}
        multiline
        textAlignVertical="top"
      />
      {phase === 'failed' && <Banner kind="error" message={t('reportFailed')} />}
      <AppButton
        testID="report-send"
        label={t('reportSend')}
        onPress={() => void send()}
        disabled={comment.trim() === ''}
        loading={sending}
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
      {/* The window is not resized by the keyboard, so the sheet makes the room itself (ui/keyboard.ts). */}
      <View style={{ height: keyboard }} />
    </Sheet>
  );
}
