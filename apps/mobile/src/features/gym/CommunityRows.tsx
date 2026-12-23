import { t } from '@/lib/i18n';
import { ListRow, ShapeBadge } from '@/ui';

/** The card's way to the gym challenge, the private streak and referrals (G22.app). It reads nothing itself (NF-04). */
export function CommunityRows({
  gymId,
  open,
}: {
  readonly gymId: string;
  readonly open: (pathname: string, params: Record<string, string>) => void;
}) {
  return (
    <>
      <ListRow
        title={t('chlCardRow')}
        supporting={t('chlCardRowHint')}
        leading={<ShapeBadge icon="trophy" shape="cookie12" tone="accent" />}
        onPress={() => open('/gym/[gymId]/challenge', { gymId })}
      />
      <ListRow
        title={t('chlReferRow')}
        supporting={t('chlReferRowHint')}
        leading={<ShapeBadge icon="star" shape="cookie9" tone="tonal" />}
        onPress={() => open('/gym/[gymId]/refer', { gymId })}
      />
    </>
  );
}
