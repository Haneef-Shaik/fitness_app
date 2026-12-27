import links from './legal-links.json';

/**
 * Where the privacy policy is published (docs/release/STORE-LISTING.md). The address is in a JSON file because the Health Connect
 * config plugin, which is CommonJS, builds it into the Android app too. It must match the address given to Google Play.
 */
export const PRIVACY_POLICY_URL: string = links.privacyPolicyUrl;
