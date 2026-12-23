/**
 * Copy for barcode scanning (AP-7, H-17). Spread into en.ts and hi.ts, so the parity test covers every key. Product names
 * and brands are data from the food database and are not translated. The Hindi is unreviewed (OW-13).
 */
export const barcodeEn = {
  barcodeWayTitle: 'Scan a barcode',
  barcodeWayHint: 'Point the camera at the pack',
  barcodeTitle: 'Scan the pack',
  barcodeAddingTo: 'Adding to {category}',
  barcodeHint: 'Point at the barcode on the pack',
  barcodeCameraLoading: 'Opening the camera…',
  barcodePrimerTitle: 'Scan it, check it, log it',
  barcodePrimerBody:
    'The camera only reads the barcode: nothing is photographed or recorded. The barcode number alone is looked up in Open Food Facts, and nothing is logged until you confirm the portion.',
  barcodeAllowCamera: 'Allow camera',
  barcodeCameraOff:
    'The camera is off for FitLog. Turn it on in Settings, or type the number under the barcode.',
  barcodeOpenSettings: 'Open Settings',
  barcodeSettingsFailed: 'Settings could not be opened. Type the number under the barcode instead.',
  barcodeTypeLabel: 'Barcode number',
  barcodeLookUp: 'Look up number',
  barcodeSent:
    'The barcode number is sent to Open Food Facts. Like any web request it shows your internet address.',
  barcodeBadNumber: 'That is not a barcode number. Check the digits printed under the bars.',
  barcodeLooking: 'Looking up {code}…',
  barcodeFromOff: 'From Open Food Facts · ODbL',
  barcodeFromMine: 'From your foods',
  barcodeCheckPack: 'Added by the public: check it against the pack.',
  barcodeReview: 'Review portion',
  barcodeAgain: 'Scan another',
  barcodeUnknownTitle: 'This one is not in the database',
  barcodeUnknownBody:
    'Barcode {code} has no product yet. Add it from the label once and the next scan finds it.',
  barcodeInStoreBody:
    'Barcode {code} was printed by the shop, so no food database has it. Add it from the label once and the next scan finds it.',
  barcodeIncompleteTitle: '{name} has no nutrition facts yet',
  barcodeIncompleteBody: 'Type them from the label once and the next scan finds it.',
  barcodeCreate: 'Create this food',
  barcodeQuickAdd: 'Quick add instead',
  barcodeFailedTitle: 'Could not look it up',
  barcodeOfflineBody: 'Open Food Facts could not be reached. Check your connection and try again.',
  barcodeBusyBody: 'Too many scans in a minute. Wait a moment and try again.',
  barcodeErrorBody: 'Open Food Facts did not answer properly. Try again in a little while.',
  barcodeRetry: 'Try again',
  barcodeLinkFailed: 'The page could not be opened.',
  setBarcodeSiteLink: 'openfoodfacts.org website',
  setBarcodeLicenceLink: 'ODbL 1.0 licence text',
  setBarcodeSection: 'Barcode scanning',
  setBarcodeNotice:
    'Scanned barcodes are looked up in Open Food Facts (https://openfoodfacts.org), available under the Open Database License (ODbL) 1.0, with individual contents under the Database Contents License (DbCL) 1.0. Only the barcode number is sent, not your account or food diary; like any web request it shows your internet address. Product photos are not used. The public fills in the values, so check them against the pack.',
} as const;

export const barcodeHi: Record<keyof typeof barcodeEn, string> = {
  barcodeWayTitle: 'बारकोड स्कैन करें',
  barcodeWayHint: 'कैमरा पैकेट पर रखें',
  barcodeTitle: 'पैकेट स्कैन करें',
  barcodeAddingTo: '{category} में जोड़ रहे हैं',
  barcodeHint: 'पैकेट के बारकोड पर कैमरा रखें',
  barcodeCameraLoading: 'कैमरा खुल रहा है…',
  barcodePrimerTitle: 'स्कैन करें, जाँचें, दर्ज करें',
  barcodePrimerBody:
    'कैमरा सिर्फ़ बारकोड पढ़ता है: कोई फ़ोटो या रिकॉर्डिंग नहीं होती। सिर्फ़ बारकोड का नंबर Open Food Facts में खोजा जाता है, और मात्रा पक्की करने तक कुछ दर्ज नहीं होता।',
  barcodeAllowCamera: 'कैमरा चालू करें',
  barcodeCameraOff:
    'FitLog के लिए कैमरा बंद है। Settings में चालू करें, या बारकोड के नीचे लिखा नंबर टाइप करें।',
  barcodeOpenSettings: 'Settings खोलें',
  barcodeSettingsFailed: 'Settings नहीं खुल सकी। बारकोड के नीचे लिखा नंबर टाइप करें।',
  barcodeTypeLabel: 'बारकोड नंबर',
  barcodeLookUp: 'नंबर खोजें',
  barcodeSent:
    'बारकोड नंबर Open Food Facts को भेजा जाता है। किसी भी वेब अनुरोध की तरह इससे आपका इंटरनेट पता दिखता है।',
  barcodeBadNumber: 'यह बारकोड नंबर नहीं है। धारियों के नीचे छपे अंक जाँचें।',
  barcodeLooking: '{code} खोज रहे हैं…',
  barcodeFromOff: 'Open Food Facts से · ODbL',
  barcodeFromMine: 'आपके अपने खाद्य से',
  barcodeCheckPack: 'जानकारी लोगों ने डाली है: पैकेट से मिला लें।',
  barcodeReview: 'मात्रा जाँचें',
  barcodeAgain: 'दूसरा स्कैन करें',
  barcodeUnknownTitle: 'यह डेटाबेस में नहीं है',
  barcodeUnknownBody:
    'बारकोड {code} का कोई उत्पाद अभी नहीं है। लेबल देखकर एक बार जोड़ें, अगली बार स्कैन से मिल जाएगा।',
  barcodeInStoreBody:
    'बारकोड {code} दुकान ने छापा है, इसलिए किसी खाद्य डेटाबेस में नहीं होगा। लेबल देखकर एक बार जोड़ें, अगली बार स्कैन से मिल जाएगा।',
  barcodeIncompleteTitle: '{name} की पोषण जानकारी अभी नहीं है',
  barcodeIncompleteBody: 'लेबल से एक बार भरें, अगली बार स्कैन से मिल जाएगा।',
  barcodeCreate: 'यह खाद्य बनाएँ',
  barcodeQuickAdd: 'इसके बजाय झट से जोड़ें',
  barcodeFailedTitle: 'खोज नहीं हो सकी',
  barcodeOfflineBody: 'Open Food Facts तक पहुँच नहीं हो सकी। कनेक्शन जाँचें और फिर कोशिश करें।',
  barcodeBusyBody: 'एक मिनट में बहुत ज़्यादा स्कैन हुए। थोड़ा रुककर फिर कोशिश करें।',
  barcodeErrorBody: 'Open Food Facts से सही जवाब नहीं मिला। थोड़ी देर में फिर कोशिश करें।',
  barcodeRetry: 'फिर कोशिश करें',
  barcodeLinkFailed: 'पेज नहीं खुल सका।',
  setBarcodeSiteLink: 'openfoodfacts.org वेबसाइट',
  setBarcodeLicenceLink: 'ODbL 1.0 लाइसेंस का पाठ',
  setBarcodeSection: 'बारकोड स्कैनिंग',
  setBarcodeNotice:
    'स्कैन किए बारकोड Open Food Facts (https://openfoodfacts.org) में खोजे जाते हैं, जो Open Database License (ODbL) 1.0 के अंतर्गत उपलब्ध है और उसकी अलग-अलग सामग्री Database Contents License (DbCL) 1.0 के अंतर्गत। सिर्फ़ बारकोड नंबर भेजा जाता है, आपका खाता या खाने की डायरी नहीं; किसी भी वेब अनुरोध की तरह इससे आपका इंटरनेट पता दिखता है। उत्पाद की तस्वीरें इस्तेमाल नहीं होतीं। जानकारी लोग भरते हैं, इसलिए पैकेट से मिला लें।',
};
