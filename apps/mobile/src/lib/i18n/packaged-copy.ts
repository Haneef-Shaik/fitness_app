/**
 * Copy for packaged products in food search (G14.data, H-04). Spread into en.ts and hi.ts, so the parity test covers every
 * key. "Open Food Facts" is the database's name and is not translated. The Hindi is unreviewed (OW-13).
 */
export const packagedEn = {
  packagedTitle: 'Packaged products',
  packagedLooking: 'Looking for packaged products…',
  packagedOffline: 'You’re offline, so packaged products can’t be searched.',
  packagedFailed: 'Packaged products didn’t load.',
  packagedRetry: 'Try again',
} as const;

export const packagedHi: Record<keyof typeof packagedEn, string> = {
  packagedTitle: 'पैकेट वाले उत्पाद',
  packagedLooking: 'पैकेट वाले उत्पाद खोज रहे हैं…',
  packagedOffline: 'आप ऑफ़लाइन हैं, इसलिए पैकेट वाले उत्पाद नहीं खोजे जा सकते।',
  packagedFailed: 'पैकेट वाले उत्पाद लोड नहीं हुए।',
  packagedRetry: 'फिर कोशिश करें',
};
