/**
 * Copy for packaged products in food search (G14.data, H-04). Spread into en.ts and hi.ts, so the parity test covers every
 * key. "Open Food Facts" is the database's name and is not translated. The Hindi is unreviewed (OW-13).
 */
export const packagedEn = {
  packagedTitle: 'Packaged products',
  packagedSource: 'Source: Open Food Facts',
  packagedLooking: 'Looking for packaged products…',
  packagedOffline: 'Packaged products need a connection.',
  packagedFailed: 'Packaged products could not be loaded.',
  packagedRetry: 'Try again',
} as const;

export const packagedHi: Record<keyof typeof packagedEn, string> = {
  packagedTitle: 'पैकेट वाले उत्पाद',
  packagedSource: 'स्रोत: Open Food Facts',
  packagedLooking: 'पैकेट वाले उत्पाद खोज रहे हैं…',
  packagedOffline: 'पैकेट वाले उत्पादों के लिए कनेक्शन चाहिए।',
  packagedFailed: 'पैकेट वाले उत्पाद लोड नहीं हो सके।',
  packagedRetry: 'फिर कोशिश करें',
};
