/**
 * Copy for vitamins and minerals (AP-12). Spread into en.ts and hi.ts, so the parity test covers every key. The Hindi is
 * unreviewed (OW-13).
 */
export const micronutrientEn = {
  microTitle: 'Vitamins and minerals',
  microSodium: 'Sodium',
  microPotassium: 'Potassium',
  microCalcium: 'Calcium',
  microIron: 'Iron',
  microMagnesium: 'Magnesium',
  microZinc: 'Zinc',
  microVitaminA: 'Vitamin A',
  microVitaminC: 'Vitamin C',
  microVitaminD: 'Vitamin D',
  microVitaminB12: 'Vitamin B12',
  microFolate: 'Folate',
  microUnitMg: 'mg',
  microUnitUg: 'µg',
  microNotZero: 'Only what a source lists is shown. Anything else is unknown, not zero.',
  microNoneListed:
    'No vitamins or minerals are listed for this pack. That doesn’t mean there are none.',
  microFromAll: 'from all {total} items',
  microFromOne: 'from the one item',
  microFromSome: 'known from {known} of {total} items',
  microAdd: 'Add vitamins and minerals',
  microAddHint: 'From the label, for the amount above. Leave blank what it doesn’t list.',
  microOtherAmount:
    'The saved vitamins and minerals were for another amount. Type the ones for this amount; blank stays unknown.',
  microTooLarge: '{name} is too large to be a label value.',
};

export const micronutrientHi: typeof micronutrientEn = {
  microTitle: 'विटामिन और खनिज',
  microSodium: 'सोडियम',
  microPotassium: 'पोटैशियम',
  microCalcium: 'कैल्शियम',
  microIron: 'आयरन',
  microMagnesium: 'मैग्नीशियम',
  microZinc: 'ज़िंक',
  microVitaminA: 'विटामिन A',
  microVitaminC: 'विटामिन C',
  microVitaminD: 'विटामिन D',
  microVitaminB12: 'विटामिन B12',
  microFolate: 'फ़ोलेट',
  microUnitMg: 'मिग्रा',
  microUnitUg: 'माइक्रोग्राम',
  microNotZero: 'सिर्फ़ वही दिखता है जो स्रोत में लिखा है। बाकी अज्ञात है, शून्य नहीं।',
  microNoneListed:
    'इस पैक के लिए कोई विटामिन या खनिज दर्ज नहीं है। इसका मतलब यह नहीं कि उसमें कुछ नहीं है।',
  microFromAll: 'सभी {total} चीज़ों से',
  microFromOne: 'एक चीज़ से',
  microFromSome: '{total} में से {known} चीज़ों से ज्ञात',
  microAdd: 'विटामिन और खनिज जोड़ें',
  microAddHint: 'लेबल से, ऊपर दी गई मात्रा के लिए। जो लेबल में नहीं है उसे खाली छोड़ें।',
  microOtherAmount:
    'सहेजे गए विटामिन और खनिज किसी और मात्रा के लिए थे। इस मात्रा वाले लिखें; खाली का मतलब अज्ञात है।',
  microTooLarge: '{name} की संख्या लेबल के मान के लिए बहुत बड़ी है।',
};
