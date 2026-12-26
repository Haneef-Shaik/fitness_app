/**
 * Copy for the muscle body map (AP-4: D-02, G-05, E-08). Spread into en.ts and hi.ts, so the parity test covers every
 * key. Muscle names are data and are not translated here. The Hindi is unreviewed (OW-13).
 */
export const bodyMapEn = {
  bodyMapTitle: 'Muscles worked',
  bodyMapFront: 'Front',
  bodyMapBack: 'Back',
  bodyMapMain: 'Main',
  bodyMapSecondary: 'Also worked',
  bodyMapMost: 'Most sets',
  bodyMapSome: 'Some',
  bodyMapFewest: 'Fewest',
  bodyMapLabel: 'Muscle map.',
  bodyMapVolumeLabel: 'Muscle map of the sets you did.',
  bodyMapMainList: 'Main muscles: {list}.',
  bodyMapSecondaryList: 'Also worked: {list}.',
  bodyMapRow: '{muscle}: {sets}.',
  bodyMapUndrawn: 'Not drawn on the diagram: {list}.',
  bodyMapVolumeNote:
    'The stronger the colour, the more sets that muscle did in this period. Warm-ups aren’t counted.',
  setArtworkSection: 'Body diagram',
  setArtworkLicence: '{licence} licence',
} as const;

export const bodyMapHi = {
  bodyMapTitle: 'जिन मांसपेशियों पर काम हुआ',
  bodyMapFront: 'सामने',
  bodyMapBack: 'पीछे',
  bodyMapMain: 'मुख्य',
  bodyMapSecondary: 'साथ में',
  bodyMapMost: 'सबसे ज़्यादा सेट',
  bodyMapSome: 'कुछ सेट',
  bodyMapFewest: 'सबसे कम सेट',
  bodyMapLabel: 'मांसपेशी नक्शा।',
  bodyMapVolumeLabel: 'आपके किए सेट का मांसपेशी नक्शा।',
  bodyMapMainList: 'मुख्य मांसपेशियाँ: {list}।',
  bodyMapSecondaryList: 'साथ में काम करने वाली: {list}।',
  bodyMapRow: '{muscle}: {sets}।',
  bodyMapUndrawn: 'चित्र पर नहीं दिखाई गई: {list}।',
  bodyMapVolumeNote:
    'रंग जितना गहरा, इस अवधि में उस मांसपेशी के उतने ज़्यादा सेट। वार्म-अप नहीं गिने जाते।',
  setArtworkSection: 'शरीर का चित्र',
  setArtworkLicence: '{licence} लाइसेंस',
} as const;
