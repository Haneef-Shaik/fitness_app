import { useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { AI_DAILY_LIMITS } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, ShapeBadge, Sheet, WavyProgress } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { periodLabel, priceLine, trialLabel } from './model';
import type { StoreProduct } from './store';
import type { Pro } from './use-pro';

function Benefit({ icon, text }: { icon: IconName; text: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
      <ShapeBadge icon={icon} shape="clover4" tone="coach" />
      <AppText style={{ flex: 1 }}>{text}</AppText>
    </View>
  );
}

function Hero({ ended }: { ended: 'expired' | 'revoked' | null }) {
  const { theme } = useTheme();
  return (
    <>
      {ended && (
        <Card tone="high">
          <AppText variant="titleMedium">
            {t(ended === 'revoked' ? 'proRevokedTitle' : 'proExpiredTitle')}
          </AppText>
          <AppText tone="muted">{t('proEndedBody')}</AppText>
        </Card>
      )}
      <View style={{ alignItems: 'center', gap: theme.spacing.md }}>
        <ShapeBadge
          icon="psychology"
          shape="cookie12"
          tone="accent"
          size={theme.dimensions.heroArt}
        />
        <AppText variant="headline" style={{ textAlign: 'center' }}>
          {t('proHeadline')}
        </AppText>
      </View>
      <Card>
        <Benefit
          icon="mic"
          text={tf('proBenefitDescribe', { count: String(AI_DAILY_LIMITS.text) })}
        />
        <Benefit
          icon="restaurant"
          text={tf('proBenefitPhoto', { count: String(AI_DAILY_LIMITS.photo) })}
        />
        <Benefit icon="check" text={t('proBenefitCheck')} />
        <AppText tone="muted">{t('proFreeNote')}</AppText>
      </Card>
    </>
  );
}

/** One thing the store sells: its own words and price, the trial only when the store offers it, and how it renews. */
function ProductCard({
  product,
  busy,
  onChoose,
}: {
  product: StoreProduct;
  busy: boolean;
  onChoose: () => void;
}) {
  // A plain card, so that the one lime thing on it is the button that buys.
  return (
    <Card tone="high" radius="hero">
      <AppText variant="titleMedium">{product.title}</AppText>
      {!!product.description && <AppText>{product.description}</AppText>}
      <AppText variant="headline">{priceLine(product)}</AppText>
      {product.trial && <AppText variant="titleMedium">{trialLabel(product.trial)}</AppText>}
      <AppText variant="caption">{t('proRenewal')}</AppText>
      <AppButton
        label={t(product.trial ? 'proStartTrial' : 'proSubscribe')}
        size="logger"
        loading={busy}
        onPress={onChoose}
      />
    </Card>
  );
}

/** P-02: what a trial leads to, read before it starts. */
function TrialSheet({
  product,
  onStart,
  onDismiss,
}: {
  product: StoreProduct | null;
  onStart: (product: StoreProduct) => void;
  onDismiss: () => void;
}) {
  return (
    <Sheet
      visible={!!product}
      title={product?.trial ? trialLabel(product.trial) : ''}
      closeLabel={t('proClose')}
      onDismiss={onDismiss}
      testID="pro-trial-sheet"
    >
      {product && (
        <>
          <AppText>
            {tf('proTrialSheetBody', {
              price: product.price,
              period: periodLabel(product.period),
            })}
          </AppText>
          <AppButton label={t('proStartTrial')} onPress={() => onStart(product)} />
        </>
      )}
    </Sheet>
  );
}

function Products({ pro }: { pro: Pro }) {
  const [trial, setTrial] = useState<StoreProduct | null>(null);
  const { products } = pro;
  if (products.kind === 'unconfigured')
    return (
      <Card tone="high" testID="pro-unavailable">
        <AppText variant="titleMedium">{t('proUnavailableTitle')}</AppText>
        <AppText tone="muted">{t('proUnavailableBody')}</AppText>
      </Card>
    );
  if (products.kind === 'loading')
    return <WavyProgress variant="linear" value={null} label={t('proLoading')} />;
  if (products.kind === 'error')
    return (
      <Banner
        kind="warning"
        message={t('proProductsFailed')}
        actionLabel={t('proRetry')}
        onAction={() => void pro.reloadProducts()}
      />
    );
  return (
    <>
      {products.products.map((product) => (
        <ProductCard
          key={product.id}
          product={product}
          busy={pro.busy === 'buy'}
          onChoose={() => (product.trial ? setTrial(product) : void pro.buy(product))}
        />
      ))}
      <TrialSheet
        product={trial}
        onDismiss={() => setTrial(null)}
        onStart={(product) => {
          setTrial(null);
          void pro.buy(product);
        }}
      />
    </>
  );
}

/** P-01: benefits, the store's price, restore, the terms and a way out. */
export function PaywallOffer({ pro, ended }: { pro: Pro; ended: 'expired' | 'revoked' | null }) {
  const router = useRouter();
  return (
    <>
      <Hero ended={ended} />
      <Products pro={pro} />
      {pro.canRestore && (
        <AppButton
          label={t('proRestore')}
          variant="outline"
          loading={pro.busy === 'restore'}
          onPress={() => void pro.restore()}
        />
      )}
      <AppButton label={t('proLegal')} variant="outline" onPress={() => router.push('/about')} />
      <AppButton
        label={t('proNotNow')}
        variant="outline"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
    </>
  );
}
