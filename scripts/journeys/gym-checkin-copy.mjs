// G19.app: the words the check-in flows select on, English only (the check-in journeys run in English; the Hindi screens are pinned by the
// screen tests). gym-checkin-copy.test.mjs pins each to apps/mobile/src/lib/i18n/gym-visit-copy.ts and checkin-probe.ts, so a reworded
// screen fails there and not on the phone.
export const CHECKIN_WORDS = Object.freeze({
  T_CARD_CHECKIN: 'Check in',
  T_CHECKIN_SAVED: 'Check-in saved',
  // After the answer from the gym the same screen reads "Checked in at <gym>"; either is a durable result.
  T_CHECKIN_RESULT: 'Check-in saved|Checked in at.*',
  T_PENDING_STANDING: 'Saved on this phone',
  T_PROBE_FIELD: 'G19 test poster text',
  T_PROBE_BUTTON: 'G19 test scan',
});
