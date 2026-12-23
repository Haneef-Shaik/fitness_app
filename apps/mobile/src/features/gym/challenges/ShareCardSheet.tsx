import { useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import type Svg from 'react-native-svg';
import { SwitchRow } from '@/features/settings/parts';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, ButtonGroup, Sheet } from '@/ui';
import { ErrorLine } from './ErrorLine';
import { shareCard } from './share-card';
import { ShareCardArt } from './ShareCardArt';

export interface Achievement {
  readonly key: string;
  /** The words on its segment. */
  readonly label: string;
  readonly figure: string;
  readonly caption: string;
}

export interface ShareCardSheetProps {
  readonly visible: boolean;
  readonly gymName: string;
  /** The masked name a board shows; null when there is none to offer. */
  readonly memberName: string | null;
  readonly achievements: readonly Achievement[];
  readonly onDismiss: () => void;
}

/**
 * The preview before anything leaves the phone (PRD 17): gym branding on unless the member turns it off, their name off unless
 * they turn it on, one chosen figure, and the system share sheet only on a press.
 */
export function ShareCardSheet(props: ShareCardSheetProps) {
  const { visible, gymName, memberName, achievements, onDismiss } = props;
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const picture = useRef<Svg>(null);
  const [showGym, setShowGym] = useState(true);
  const [showName, setShowName] = useState(false);
  const [chosen, setChosen] = useState(achievements[0]?.key);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const shown = achievements.find((a) => a.key === chosen) ?? achievements[0];
  if (!shown) return null;
  const content = {
    gymName: showGym ? gymName : null,
    memberName: showName ? memberName : null,
    figure: shown.figure,
    caption: shown.caption,
  };

  async function send() {
    setBusy(true);
    setFailed(false);
    try {
      await shareCard(
        picture.current,
        [content.gymName, `${content.figure} ${content.caption}`, content.memberName]
          .filter(Boolean)
          .join(' · '),
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      visible={visible}
      title={t('chlShareTitle')}
      closeLabel={t('chlShareClose')}
      onDismiss={onDismiss}
    >
      <View style={{ alignItems: 'center' }}>
        <ShareCardArt
          ref={picture}
          {...content}
          width={Math.min(width, theme.dimensions.contentMaxWidth) * 0.6}
        />
      </View>
      {achievements.length > 1 && (
        <ButtonGroup
          label={t('chlSharePick')}
          selection="single"
          items={achievements.map((a) => ({
            key: a.key,
            label: a.label,
            selected: a.key === shown.key,
            onPress: () => setChosen(a.key),
          }))}
        />
      )}
      <SwitchRow
        title={t('chlShareGym')}
        supporting={t('chlShareGymHint')}
        icon="fitness_center"
        value={showGym}
        onChange={setShowGym}
      />
      {memberName !== null && (
        <SwitchRow
          title={t('chlShareName')}
          supporting={tf('chlShareNameHint', { name: memberName })}
          icon="person"
          value={showName}
          onChange={setShowName}
        />
      )}
      <ErrorLine copyKey={failed ? 'chlShareFailed' : null} />
      <AppButton label={t('chlShareSend')} loading={busy} onPress={() => void send()} />
    </Sheet>
  );
}
