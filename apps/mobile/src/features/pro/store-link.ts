import { Linking } from 'react-native';

/**
 * Manage subscription (PRD 18): the one link this feature hands to another app, and only to a store's own https page. A store
 * adapter cannot make it open anything else (a dialler, a chat, another site).
 */
const STORE_PAGE = /^https:\/\/(play\.google\.com|apps\.apple\.com)\/[^\s\\]*$/;

export const isStorePage = (url: string): boolean => STORE_PAGE.test(url);

/** False when the link is not a store page or nothing can open it. */
export async function openStorePage(url: string): Promise<boolean> {
  if (!isStorePage(url)) return false;
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
