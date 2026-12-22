import { useState, type ReactNode } from 'react';
import { t } from '@/lib/i18n';
import { AppButton } from '@/ui';

const PAGE = 20;

/** A list the server does not limit, drawn twenty at a time. */
export function PagedList<T>({
  items,
  render,
}: {
  readonly items: readonly T[];
  readonly render: (item: T) => ReactNode;
}) {
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      {items.slice(0, shown).map(render)}
      {items.length > shown && (
        <AppButton
          label={t('gymCallsShowMore')}
          variant="outline"
          onPress={() => setShown((now) => now + PAGE)}
        />
      )}
    </>
  );
}
