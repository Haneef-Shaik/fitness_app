import { Pressable, View } from 'react-native';
import { useTheme } from '@/theme';
import { AppButton, type ButtonVariant } from './AppButton';
import { AppText } from './AppText';
import { Icon } from './Icon';

export interface ProposalAction {
  /** The text on the control, from `t()`: a proposal is acted on through words, never an icon or an outline. */
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
}

interface Selection {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

interface Common {
  /** Names the card as the coach's proposal ("Coach suggests"), from `t()`. Always drawn as text. */
  label: string;
  title: string;
  detail?: string;
  /** How sure the coach is, in words ("Likely", "Unsure"), from `t()`. */
  confidence?: string;
  testID?: string;
}

/** The ways to answer a proposal still waiting: text buttons, or (in a list of items) a tick box. */
type Waiting = Common & { state?: 'proposed'; stateText?: undefined } & (
    | { actions?: readonly [ProposalAction, ...ProposalAction[]]; selection?: undefined }
    | { selection: Selection; actions?: undefined }
  );
/** An answered proposal says so in words (`stateText`, from `t()`); it offers nothing to press. */
type Settled = Common & {
  state: 'accepted' | 'dismissed';
  stateText: string;
  actions?: undefined;
  selection?: undefined;
};

export type AiProposalCardProps = Waiting | Settled;

/**
 * Everything the coach proposes (docs/22 §4): a neutral card with violet ink and a dashed border. The
 * Light outline is only 2.70:1 against the card, so it decorates and identifies nothing: the card names
 * itself in text, every state is said in words with an icon, and the way to act on it is a text control
 * (or a tick box drawn at 3:1 or better). Nothing counts until the member presses it (PRD §16).
 */
export function AiProposalCard(props: AiProposalCardProps) {
  const { label, title, detail, confidence, testID } = props;
  const { theme } = useTheme();
  const { colors, spacing, radius, dimensions } = theme;
  const settled = props.state === 'accepted' || props.state === 'dismissed';
  const selection = props.selection;

  const card = {
    backgroundColor: colors.coachContainer,
    borderColor: colors.coachOutline,
    borderStyle: 'dashed' as const,
    borderWidth: dimensions.border,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.md,
  };

  const content = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="psychology" role="coachInk" size={dimensions.iconSmall} />
        <AppText variant="labelLargeEmphasized" style={{ color: colors.coachInk, flexShrink: 1 }}>
          {label}
        </AppText>
      </View>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="titleMedium" style={{ color: colors.onCoachContainer }}>
          {title}
        </AppText>
        {!!detail && <AppText style={{ color: colors.onCoachContainer }}>{detail}</AppText>}
        {!!confidence && (
          <AppText variant="label" style={{ color: colors.onCoachContainer }}>
            {confidence}
          </AppText>
        )}
      </View>
      {settled && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Icon
            name={props.state === 'accepted' ? 'check_circle' : 'close'}
            role="onCoachContainer"
            size={dimensions.iconSmall}
          />
          <AppText variant="label" style={{ color: colors.onCoachContainer, flexShrink: 1 }}>
            {props.stateText}
          </AppText>
        </View>
      )}
      {!settled && props.actions && (
        <View style={{ gap: spacing.sm }}>
          {props.actions.map((action) => (
            <AppButton
              key={action.label}
              label={action.label}
              variant={action.variant ?? 'secondary'}
              onPress={action.onPress}
            />
          ))}
        </View>
      )}
    </>
  );

  if (selection) {
    const spoken = [label, title, detail, confidence].filter(Boolean).join(', ');
    return (
      <Pressable
        testID={testID}
        accessibilityRole="checkbox"
        accessibilityLabel={spoken}
        accessibilityState={{ checked: selection.checked }}
        onPress={() => selection.onChange(!selection.checked)}
        style={{
          ...card,
          flexDirection: 'row',
          alignItems: 'flex-start',
          minHeight: dimensions.touchTarget,
          minWidth: dimensions.touchTarget,
        }}
      >
        <Icon
          name={selection.checked ? 'check_box' : 'check_box_outline_blank'}
          role={selection.checked ? 'coachInk' : 'onSurfaceVariant'}
          size={dimensions.icon}
        />
        <View style={{ flex: 1, gap: spacing.md }}>{content}</View>
      </Pressable>
    );
  }
  return (
    <View testID={testID} style={card}>
      {content}
    </View>
  );
}
