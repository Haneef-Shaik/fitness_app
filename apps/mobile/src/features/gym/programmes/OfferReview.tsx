import { useRef, useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import type { templateListSchema } from '@fitlog/domain';
import type { z } from 'zod';
import { getTemplate, previewOffer } from '@/data/gym-offers-api';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Choice } from '@/ui';
import { useGym } from '../GymProvider';
import { LoadGate, useLoad } from '../screens/use-load';
import { DaysPreview } from './DaysPreview';
import { BLOCKER_KEYS } from './offer-copy';
import { useOfferCommand } from './use-offer-command';

type Template = z.infer<typeof templateListSchema>[number];

/** What will be offered to whom: the gym, the member, the chosen version and its content, and the send button. */
export function OfferReview({
  template,
  member,
  onChangeMember,
}: {
  readonly template: Template;
  readonly member: { readonly id: string; readonly name: string };
  readonly onChangeMember: () => void;
}) {
  const { gym } = useGym();
  const { theme } = useTheme();
  const router = useRouter();
  const command = useOfferCommand(gym.id);
  const [version, setVersion] = useState(template.version);
  const [sent, setSent] = useState(false);
  // One offer id per member, template and version, so a retry of a lost answer is the same offer.
  const offerIds = useRef(new Map<number, string>());
  const { state, reload } = useLoad(async () => {
    const [preview, detail] = await Promise.all([
      previewOffer(gym.id, member.id, template.id, version),
      getTemplate(gym.id, template.id, version),
    ]);
    return { preview, detail };
  }, [gym.id, member.id, template.id, version]);

  async function send() {
    const offerId = offerIds.current.get(version) ?? Crypto.randomUUID();
    offerIds.current.set(version, offerId);
    const result = await command.send({
      kind: 'offer.send',
      payload: { offerId, memberId: member.id, templateId: template.id, version },
    });
    if (result.ok) setSent(true);
    else if (result.key !== 'ownErrOffline') reload();
  }

  const toOffers = () =>
    router.dismissTo({ pathname: '/gym/[gymId]/programme-offers', params: { gymId: gym.id } });

  if (sent) {
    return (
      <View style={{ gap: theme.spacing.md }}>
        <Banner kind="success" message={tf('gpSentTo', { member: member.name })} />
        <AppButton label={t('gpBackOffers')} large onPress={toOffers} />
      </View>
    );
  }
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="label">{t('gpVersion')}</AppText>
      {template.versions.map((v) => (
        <Choice
          key={v.version}
          label={tf('gpVersionItem', { name: v.name, version: v.version })}
          selected={v.version === version}
          onPress={() => {
            command.clearProblem();
            setVersion(v.version);
          }}
        />
      ))}
      <LoadGate state={state} onRetry={reload}>
        {({ preview, detail }) => (
          <>
            <AppText>
              {preview.eligible
                ? tf('gpEligible', { member: preview.memberName })
                : tf('gpBlocked', { member: preview.memberName })}
            </AppText>
            {!preview.eligible && (
              <Banner
                kind="warning"
                message={preview.blockers.map((b) => t(BLOCKER_KEYS[b])).join(' ')}
              />
            )}
            <AppText tone="muted">{tf('gpFromGym', { gym: preview.gymName })}</AppText>
            <AppText variant="titleMedium" accessibilityRole="header">
              {t('gpPreview')}
            </AppText>
            {detail.description !== '' && <AppText>{detail.description}</AppText>}
            <DaysPreview days={detail.days} />
            <Card>
              <AppText variant="titleMedium">{t('gpDecidesTitle')}</AppText>
              <AppText tone="muted">{t('gpDecidesBody')}</AppText>
            </Card>
            {command.problem && (
              <Banner kind="error" message={`${t(command.problem)} ${t('gpNotSent')}`} />
            )}
            {preview.eligible && (
              <AppButton
                label={t('gpSend')}
                large
                loading={command.busy}
                onPress={() => {
                  void send();
                }}
              />
            )}
          </>
        )}
      </LoadGate>
      <AppButton label={t('gpOtherMember')} variant="secondary" onPress={onChangeMember} />
      <AppButton label={t('gpBackOffers')} variant="secondary" onPress={toOffers} />
    </View>
  );
}
