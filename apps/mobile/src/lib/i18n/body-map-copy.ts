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
  bodyMapVolumeLabel: 'Muscle map of working sets.',
  bodyMapMainList: 'Main muscles: {list}.',
  bodyMapSecondaryList: 'Also worked: {list}.',
  bodyMapRow: '{muscle}: {sets}.',
  bodyMapUndrawn: 'Not drawn on the diagram: {list}.',
  bodyMapVolumeNote: 'Shaded by working sets for each main muscle in this period.',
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
  bodyMapVolumeLabel: 'वर्किंग सेट का मांसपेशी नक्शा।',
  bodyMapMainList: 'मुख्य मांसपेशियाँ: {list}।',
  bodyMapSecondaryList: 'साथ में काम करने वाली: {list}।',
  bodyMapRow: '{muscle}: {sets}।',
  bodyMapUndrawn: 'चित्र पर नहीं दिखाई गई: {list}।',
  bodyMapVolumeNote: 'इस अवधि में हर मुख्य मांसपेशी के वर्किंग सेट के हिसाब से रंग।',
  setArtworkSection: 'शरीर का चित्र',
  setArtworkLicence: '{licence} लाइसेंस',
} as const;
