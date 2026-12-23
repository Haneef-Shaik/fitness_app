import { CHALLENGE_RULES } from '@fitlog/domain';
import { t } from '@/lib/i18n';

/** A board name as the server masked it; only its own "no safe name" word is translated. */
export const boardName = (displayName: string) =>
  displayName === CHALLENGE_RULES.fallbackName ? t('chlNameFallback') : displayName;
