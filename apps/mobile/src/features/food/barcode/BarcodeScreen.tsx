import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { localDateAt, type Food } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { sendOperation } from '@/data/api';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Banner, Field, Header, Screen, StatePanel } from '@/ui';
import { categoryLabel, readCategories } from '../food-categories';
import { foodSaveOperation, submitFoodOperation } from '../food-commands';
import { PortionSheet } from '../PortionSheet';
import { readBarcode } from './barcode';
import type { Lookup } from './off-product';
import { ProductCard } from './ProductCard';
import { isFromOff, offProductPage, productDraft, productFood } from './saved-food';
import { ScanViewfinder } from './ScanViewfinder';
import { useBarcodeScan } from './useBarcodeScan';

const FAILURE = {
  offline: 'barcodeOfflineBody',
  busy: 'barcodeBusyBody',
  error: 'barcodeErrorBody',
} as const;

/** The number under the bars, for a damaged label or a camera that is off. */
function TypedEntry({ onRead }: { readonly onRead: ReturnType<typeof useBarcodeScan>['read'] }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  function submit() {
    const barcode = readBarcode(typed);
    if (!barcode) return setError(t('barcodeBadNumber'));
    onRead(barcode);
  }
  return (
    <>
      <Field
        label={t('barcodeTypeLabel')}
        value={typed}
        inputMode="numeric"
        returnKeyType="search"
        maxLength={20}
        onChangeText={(value) => {
          setTyped(value);
          setError('');
        }}
        onSubmitEditing={submit}
        {...(error ? { error } : {})}
      />
      <AppButton label={t('barcodeLookUp')} variant="secondary" onPress={submit} />
      <AppText variant="caption" tone="muted">
        {t('barcodeSent')}
      </AppText>
    </>
  );
}

/**
 * H-17: scan a packaged food and log it. Permission, scan, product, portion review on the same sheet as every other food,
 * then an ordinary confirmed item. A barcode the database does not know leads to a custom food or a quick add.
 */
export function BarcodeScreen() {
  const { data, profile, store, offline, drafts } = useMember();
  const router = useRouter();
  const { category = 'breakfast', date = localDateAt(new Date(), profile.timezone) } =
    useLocalSearchParams<{ category?: string; date?: string }>();
  const { scan, saved, lookup, read, retry, clear } = useBarcodeScan(data.foods, profile.id);
  const [reviewing, setReviewing] = useState(false);
  const product = lookup?.status === 'found' ? lookup.product : null;
  const food: Food | null =
    saved ?? (scan && product ? productFood(product, scan.foodId, profile.id) : null);

  const again = () => {
    setReviewing(false);
    clear();
  };
  const meal = { category, date };
  // Replaced: the quick add goes back to the diary after saving, not to a panel that still offers it.
  const quickAdd = () => router.replace({ pathname: '/food-quick', params: meal });
  const create = (code: string, name?: string) =>
    router.push({
      pathname: '/food-custom',
      params: { ...meal, barcode: code, ...(name ? { name } : {}) },
    });

  return (
    <Screen>
      <Header title={t('barcodeTitle')} back />
      <AppText tone="muted">{tf('barcodeAddingTo', { category: categoryLabel(category) })}</AppText>
      {offline && <Banner kind="offline" message={t('foodOfflineAdd')} />}
      {!scan ? (
        <>
          <ScanViewfinder onRead={read} />
          <TypedEntry onRead={read} />
        </>
      ) : food ? (
        <ProductCard
          food={food}
          pack={product?.pack ?? null}
          mine={!!saved}
          page={isFromOff(food) ? offProductPage(scan.barcode.code) : null}
          onReview={() => setReviewing(true)}
        />
      ) : lookup === null ? (
        <StatePanel kind="loading" title={tf('barcodeLooking', { code: scan.barcode.code })} />
      ) : (
        <NoProduct
          lookup={lookup}
          code={scan.barcode.code}
          inStore={scan.barcode.inStore}
          onCreate={create}
          onRetry={retry}
          onQuickAdd={quickAdd}
        />
      )}
      {scan && <AppButton label={t('barcodeAgain')} variant="outline" onPress={again} />}
      {scan && food && reviewing && (
        <PortionSheet
          key={food.id}
          subject={{ kind: 'food', food }}
          category={category}
          categories={readCategories(drafts)}
          date={date}
          favourite={data.favourites.some((f) => f.kind === 'food' && f.id === food.id)}
          {...(saved
            ? {}
            : {
                attribution: t('barcodeFromOff'),
                save: () =>
                  submitFoodOperation(
                    store,
                    sendOperation,
                    foodSaveOperation(profile.id, scan.operation, productDraft(food), 0),
                  ),
              })}
          onDismiss={() => setReviewing(false)}
          onAdded={() => {
            setReviewing(false);
            router.back();
          }}
        />
      )}
    </Screen>
  );
}

function NoProduct({
  lookup,
  code,
  inStore,
  onCreate,
  onRetry,
  onQuickAdd,
}: {
  /** A 'found' lookup never reaches here: the screen shows the product instead. */
  readonly lookup: Lookup;
  readonly code: string;
  readonly inStore: boolean;
  readonly onCreate: (code: string, name?: string) => void;
  readonly onRetry: () => void;
  readonly onQuickAdd: () => void;
}) {
  const quickAdd = { label: t('barcodeQuickAdd'), onPress: onQuickAdd };
  const createFood = (name?: string) => ({
    label: t('barcodeCreate'),
    onPress: () => onCreate(code, name),
  });
  if (lookup.status === 'unavailable') {
    return (
      <>
        <StatePanel
          kind="error"
          title={t('barcodeFailedTitle')}
          body={t(FAILURE[lookup.reason])}
          action={{ label: t('barcodeRetry'), onPress: onRetry }}
          secondaryAction={createFood()}
        />
        <AppButton label={t('barcodeQuickAdd')} variant="outline" onPress={onQuickAdd} />
      </>
    );
  }
  if (lookup.status === 'incomplete') {
    return (
      <StatePanel
        kind="empty"
        icon="edit"
        title={tf('barcodeIncompleteTitle', { name: lookup.name })}
        body={t('barcodeIncompleteBody')}
        action={createFood(lookup.name)}
        secondaryAction={quickAdd}
      />
    );
  }
  return (
    <StatePanel
      kind="empty"
      icon="search"
      title={t('barcodeUnknownTitle')}
      body={tf(inStore ? 'barcodeInStoreBody' : 'barcodeUnknownBody', { code })}
      action={createFood()}
      secondaryAction={quickAdd}
    />
  );
}
