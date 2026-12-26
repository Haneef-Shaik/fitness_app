import { View } from 'react-native';
import { t, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Choice, Field } from '@/ui';
import {
  FREQUENCIES,
  FREQUENCY_COPY,
  KINDS,
  KIND_COPY,
  MAX_EXPECTED,
  MAX_WORDS,
  type ReportAnswers,
} from './report-details';

export interface ReportQuestionsProps {
  answers: ReportAnswers;
  onChange: (changes: Partial<ReportAnswers>) => void;
  /** The report was opened from a screen that stopped, which already says what kind of problem it is. */
  crashed: boolean;
  disabled: boolean;
}

/** What went wrong, and the short questions that save asking the tester again. Only the first needs an answer. */
export function ReportQuestions({ answers, onChange, crashed, disabled }: ReportQuestionsProps) {
  const {
    theme: { dimensions },
  } = useTheme();
  return (
    <>
      <Field
        testID="report-comment"
        label={t('reportCommentLabel')}
        placeholder={t('reportCommentHint')}
        value={answers.words}
        onChangeText={(words) => onChange({ words })}
        maxLength={MAX_WORDS}
        editable={!disabled}
        multiline
        textAlignVertical="top"
        // Long words scroll inside the field, so that the next one stays above the keyboard.
        style={{ maxHeight: dimensions.previewMinHeight }}
      />
      {!crashed && (
        <Field
          testID="report-expected"
          label={t('reportExpectedLabel')}
          placeholder={t('reportExpectedHint')}
          value={answers.expected}
          onChangeText={(expected) => onChange({ expected })}
          maxLength={MAX_EXPECTED}
          editable={!disabled}
          multiline
          textAlignVertical="top"
          style={{ maxHeight: dimensions.previewMinHeight }}
        />
      )}
      {!crashed && (
        <Question
          label={t('reportKindLabel')}
          options={KINDS}
          copy={KIND_COPY}
          value={answers.kind}
          onChange={(kind) => onChange({ kind })}
          disabled={disabled}
        />
      )}
      <Question
        label={t('reportOftenLabel')}
        options={FREQUENCIES}
        copy={FREQUENCY_COPY}
        value={answers.often}
        onChange={(often) => onChange({ often })}
        disabled={disabled}
      />
    </>
  );
}

interface QuestionProps<Option extends string> {
  label: string;
  options: readonly Option[];
  copy: Record<Option, CopyKey>;
  value: Option | null;
  onChange: (value: Option | null) => void;
  disabled: boolean;
}

/** One optional choice. Pressing the chosen one again takes it back, because no answer is an answer here. */
function Question<Option extends string>({
  label,
  options,
  copy,
  value,
  onChange,
  disabled,
}: QuestionProps<Option>) {
  const {
    theme: { spacing },
  } = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="label">{label}</AppText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}
      >
        {options.map((option) => (
          <Choice
            key={option}
            label={t(copy[option])}
            selected={value === option}
            disabled={disabled}
            onPress={() => onChange(value === option ? null : option)}
          />
        ))}
      </View>
    </View>
  );
}
