/** Copy for the member import (O-06) and the errors every gym command screen shares (G17.app). The Hindi is unreviewed (OW-13). */
export const gymImportEn = {
  ownErrChanged: 'This changed while you were working. Go back, open it again and check it.',
  ownErrReadOnly: 'This gym is closed and can’t be changed.',
  ownErrDenied: 'Your role can’t do this any more.',
  ownErrRejected: 'Some details aren’t accepted. Check them and try again.',
  ownErrOffline: 'No connection, so this may not be saved. Try again when you are online.',
  ownErrGeneral: 'Couldn’t save this. Try again.',
  ownImportTitle: 'Import members',
  ownImportIntro:
    'Choose your member list: an Excel (.xlsx) or CSV file on this phone. You check every row before anything is saved.',
  ownImportColumnsTitle: 'Which columns does the file need?',
  ownImportColumnsNeeded: 'Every member needs: {columns}',
  ownImportColumnsExtra: 'You can also add: {columns}',
  ownImportColumnsHelp:
    'Write these names in the first row, exactly as shown. Under age_status write adult or unknown. Write dates as 2026-01-31. external_member_id is your own ID for the member.',
  ownImportPick: 'Choose a file',
  ownImportReading: 'Reading the file',
  ownImportModeCreate: 'Add new members',
  ownImportModeUpdate: 'Add new members and update existing ones',
  ownImportModeUpdateHint:
    'Existing members are found by your own member ID in the file. Their plan, dates and dues stay as they are.',
  ownImportSummary:
    '{rows} rows · {valid} ready · {errors} with errors · {duplicates} possible duplicates',
  ownImportUpdates: '{updates} will update an existing member',
  ownImportFilterAll: 'All',
  ownImportFilterErrors: 'Errors',
  ownImportFilterDuplicates: 'Duplicates',
  ownImportFilterReady: 'Ready',
  ownImportRow: 'Row {row}',
  ownImportShowMore: 'Show more rows',
  ownImportSelectReady: 'Select all ready rows',
  ownImportSelected: '{count} selected to save',
  ownImportReviewDuplicate: 'Possible duplicate. Select it only if this is a different person.',
  ownImportNotice:
    'I confirm I may add these people to this gym’s member list. No invite, payment or message is sent.',
  ownImportCommit: 'Save members ({count})',
  ownImportSaving: 'Saving the members',
  ownImportDoneTitle: 'Import finished',
  ownImportDone: '{saved} saved · {updated} updated · {skipped} skipped · {errors} not saved',
  ownImportAnother: 'Import another file',
  ownImportOpenRegister: 'See the members',
  ownImportStale: 'The file changed on the server. Check it again before saving.',
  ownImportNoRows: 'Select at least one row to save.',
  ownImportIgnored: 'These columns are not used: {columns}',
  ownCsvEmpty: 'The file is empty or has no member rows.',
  ownCsvNoName:
    'The first row must hold the column names, and one of them must be “name”. The columns are listed above.',
  ownCsvTooMany: 'The file has more than 2,000 rows. Split it and import in parts.',
  ownCsvTooLarge: 'The file is larger than 10 MB. Split it and import in parts.',
  ownCsvCell: 'Row {row} has a cell longer than 500 characters.',
  ownCsvRagged: 'Row {row} has more cells than the header.',
  ownCsvQuote: 'A quote in the file is not closed.',
  ownCsvDuplicateColumn: 'Two columns have the same name.',
  ownFileBinary: 'This doesn’t look like a CSV or Excel file. Choose a .csv or .xlsx file.',
  ownFileUnreadable:
    'This file can’t be read. It may be damaged. Save it again as .xlsx or CSV and choose it again.',
  ownFileUnsupported:
    'This type of file can’t be imported. Open it in your spreadsheet app, save it as .xlsx or CSV, and choose that file.',
  ownFileUnsafe:
    'This file can’t be opened safely. Save it again from your spreadsheet app as .xlsx or CSV.',
  ownFileMissing: 'The file is no longer there. Choose it again.',
  ownRowErrorUnknown: 'This row can’t be imported.',
  ownRowErr_NAME_REQUIRED: 'Name is missing.',
  ownRowErr_NAME_TOO_LONG: 'Name is longer than 100 characters.',
  ownRowErr_PHONE_INVALID: 'Phone number isn’t a valid Indian mobile number.',
  ownRowErr_EMAIL_INVALID: 'Email isn’t valid.',
  ownRowErr_AGE_STATUS_REQUIRED: 'Age status is missing (adult or unknown).',
  ownRowErr_AGE_STATUS_INVALID: 'Age status must be adult or unknown.',
  ownRowErr_MINOR_DISABLED: 'Members under 18 can’t be added.',
  ownRowErr_JOINED_ON_REQUIRED: 'Joined date is missing.',
  ownRowErr_JOINED_ON_INVALID:
    'Joined date must be written YYYY-MM-DD, or be a cell formatted as a date.',
  ownRowErr_EXTERNAL_ID_TOO_LONG: 'External ID is longer than 64 characters.',
  ownRowErr_TAGS_INVALID: 'Tags: at most 10, each up to 40 characters.',
  ownRowErr_OPENING_DUE_INVALID:
    'Opening due isn’t a valid amount. Use digits only, with a dot for paise (1500 or 1500.50, not 1,500 or 1500,50).',
  ownRowErr_FINANCIAL_COLUMNS_NEED_OWNER_OR_MANAGER:
    'Plan, dates and opening due need an owner or manager.',
  ownRowErr_PLAN_UNKNOWN: 'No plan has this code.',
  ownRowErr_PLAN_AMBIGUOUS: 'More than one plan has this code.',
  ownRowErr_PLAN_ARCHIVED: 'This plan is archived.',
  ownRowErr_STARTS_ON_REQUIRED: 'Start date is missing for the plan.',
  ownRowErr_STARTS_ON_INVALID:
    'Start date must be written YYYY-MM-DD, or be a cell formatted as a date.',
  ownRowErr_STARTS_ON_NEEDS_PLAN: 'A start date needs a plan code.',
  ownRowErr_ENDS_ON_INVALID:
    'End date must be written YYYY-MM-DD, or be a cell formatted as a date.',
  ownRowErr_ENDS_ON_NEEDS_PLAN: 'An end date needs a plan code.',
  ownRowErr_ENDS_BEFORE_START: 'End date is not after the start date.',
  ownRowErr_ROW_NUMBER_INVALID: 'Row number is invalid.',
  ownRowErr_VALUE_NOT_TEXT: 'A cell isn’t text.',
  ownRowErr_FINANCIAL_COLUMNS_IGNORED:
    'Plan, dates and opening due are ignored for a known member.',
  ownRowErr_PHONE_STORED_AS_NUMBER:
    'The spreadsheet saved this phone number as a rounded number, so its digits are lost. Format the phone column as Text and enter it again.',
  ownRowErr_PHONE_TOO_SHORT:
    'Phone number has too few digits. It needs 10 digits starting with 6 to 9 (a +91 or 0 in front is fine).',
  ownRowErr_PHONE_TOO_LONG:
    'Phone number has too many digits for an Indian mobile number. It needs 10 digits starting with 6 to 9 (a +91 or 0 in front is fine).',
  ownRowErr_PHONE_BAD_START:
    'Phone number must start with 6, 7, 8 or 9 (after any +91 or 0 in front).',
  ownRowErr_PHONE_NOT_DIGITS:
    'Phone number has letters or symbols. Use digits only (spaces, dashes, dots, brackets and a +91 at the start are fine).',
  ownImportRowPhone: 'Phone to save: {phone}',
} as const;

export const gymImportHi = {
  ownErrChanged: 'काम करते समय यह बदल गया। वापस जाकर इसे फिर से खोलें और जाँचें।',
  ownErrReadOnly: 'यह जिम बंद हो चुका है और इसमें बदलाव नहीं हो सकता।',
  ownErrDenied: 'आपकी भूमिका अब यह नहीं कर सकती।',
  ownErrRejected: 'कुछ जानकारी स्वीकार नहीं हुई। जाँचकर फिर कोशिश करें।',
  ownErrOffline: 'कनेक्शन नहीं है, इसलिए शायद यह सेव नहीं हुआ। ऑनलाइन होने पर फिर कोशिश करें।',
  ownErrGeneral: 'यह सेव नहीं हो सका। फिर कोशिश करें।',
  ownImportTitle: 'सदस्य इम्पोर्ट करें',
  ownImportIntro:
    'अपनी सदस्य सूची चुनें: इस फ़ोन की Excel (.xlsx) या CSV फ़ाइल। कुछ भी सेव होने से पहले आप हर पंक्ति देखते हैं।',
  ownImportColumnsTitle: 'फ़ाइल में कौन से कॉलम चाहिए?',
  ownImportColumnsNeeded: 'हर सदस्य के लिए ज़रूरी: {columns}',
  ownImportColumnsExtra: 'ये भी जोड़ सकते हैं: {columns}',
  ownImportColumnsHelp:
    'ये नाम पहली पंक्ति में ठीक ऐसे ही लिखें। age_status में adult या unknown लिखें। तारीख 2026-01-31 की तरह लिखें। external_member_id सदस्य के लिए आपकी अपनी ID है।',
  ownImportPick: 'फ़ाइल चुनें',
  ownImportReading: 'फ़ाइल पढ़ी जा रही है',
  ownImportModeCreate: 'नए सदस्य जोड़ें',
  ownImportModeUpdate: 'नए सदस्य जोड़ें और मौजूदा सदस्य अपडेट करें',
  ownImportModeUpdateHint:
    'मौजूदा सदस्य फ़ाइल में आपकी अपनी सदस्य ID से पहचाने जाते हैं। उनका प्लान, तारीखें और बकाया वैसे ही रहते हैं।',
  ownImportSummary:
    '{rows} पंक्तियाँ · {valid} तैयार · {errors} में गड़बड़ी · {duplicates} संभावित डुप्लिकेट',
  ownImportUpdates: '{updates} मौजूदा सदस्य अपडेट होंगे',
  ownImportFilterAll: 'सभी',
  ownImportFilterErrors: 'गड़बड़ी',
  ownImportFilterDuplicates: 'डुप्लिकेट',
  ownImportFilterReady: 'तैयार',
  ownImportRow: 'पंक्ति {row}',
  ownImportShowMore: 'और पंक्तियाँ दिखाएँ',
  ownImportSelectReady: 'सभी तैयार पंक्तियाँ चुनें',
  ownImportSelected: 'सेव के लिए {count} चुनी गईं',
  ownImportReviewDuplicate: 'संभावित डुप्लिकेट। इसे तभी चुनें जब यह अलग व्यक्ति हो।',
  ownImportNotice:
    'मैं पुष्टि करता/करती हूँ कि मैं इन लोगों को इस जिम की सदस्य सूची में जोड़ सकता/सकती हूँ। कोई इनवाइट, भुगतान या संदेश नहीं भेजा जाता।',
  ownImportCommit: 'सदस्य सेव करें ({count})',
  ownImportSaving: 'सदस्य सेव हो रहे हैं',
  ownImportDoneTitle: 'इम्पोर्ट पूरा हुआ',
  ownImportDone: '{saved} सेव · {updated} अपडेट · {skipped} छोड़े गए · {errors} सेव नहीं हुए',
  ownImportAnother: 'दूसरी फ़ाइल इम्पोर्ट करें',
  ownImportOpenRegister: 'सदस्य सूची खोलें',
  ownImportStale: 'सर्वर पर फ़ाइल बदल गई। सेव से पहले फिर जाँचें।',
  ownImportNoRows: 'सेव करने के लिए कम से कम एक पंक्ति चुनें।',
  ownImportIgnored: 'ये कॉलम इस्तेमाल नहीं होंगे: {columns}',
  ownCsvEmpty: 'फ़ाइल खाली है या उसमें कोई सदस्य पंक्ति नहीं है।',
  ownCsvNoName:
    'पहली पंक्ति में कॉलम के नाम होने चाहिए, और उनमें एक “name” होना चाहिए। कॉलम ऊपर दिए हैं।',
  ownCsvTooMany: 'फ़ाइल में 2,000 से ज़्यादा पंक्तियाँ हैं। इसे बाँटकर हिस्सों में इम्पोर्ट करें।',
  ownCsvTooLarge: 'फ़ाइल 10 MB से बड़ी है। इसे बाँटकर हिस्सों में इम्पोर्ट करें।',
  ownCsvCell: 'पंक्ति {row} में 500 अक्षरों से लंबा सेल है।',
  ownCsvRagged: 'पंक्ति {row} में हेडर से ज़्यादा सेल हैं।',
  ownCsvQuote: 'फ़ाइल में एक कोट बंद नहीं हुआ।',
  ownCsvDuplicateColumn: 'दो कॉलमों का नाम एक ही है।',
  ownFileBinary: 'यह CSV या Excel फ़ाइल जैसी नहीं लगती। .csv या .xlsx फ़ाइल चुनें।',
  ownFileUnreadable:
    'यह फ़ाइल पढ़ी नहीं जा सकती। हो सकता है वह खराब हो। उसे फिर से .xlsx या CSV के रूप में सेव करके दोबारा चुनें।',
  ownFileUnsupported:
    'इस तरह की फ़ाइल इम्पोर्ट नहीं हो सकती। उसे अपने स्प्रेडशीट ऐप में खोलकर .xlsx या CSV के रूप में सेव करें, और वह फ़ाइल चुनें।',
  ownFileUnsafe:
    'यह फ़ाइल सुरक्षित रूप से नहीं खोली जा सकती। उसे अपने स्प्रेडशीट ऐप से फिर .xlsx या CSV के रूप में सेव करें।',
  ownFileMissing: 'फ़ाइल अब वहाँ नहीं है। उसे फिर से चुनें।',
  ownRowErrorUnknown: 'यह पंक्ति इम्पोर्ट नहीं हो सकती।',
  ownRowErr_NAME_REQUIRED: 'नाम नहीं है।',
  ownRowErr_NAME_TOO_LONG: 'नाम 100 अक्षरों से लंबा है।',
  ownRowErr_PHONE_INVALID: 'फ़ोन नंबर सही भारतीय मोबाइल नंबर नहीं है।',
  ownRowErr_EMAIL_INVALID: 'ईमेल सही नहीं है।',
  ownRowErr_AGE_STATUS_REQUIRED: 'आयु स्थिति नहीं है (adult या unknown)।',
  ownRowErr_AGE_STATUS_INVALID: 'आयु स्थिति adult या unknown होनी चाहिए।',
  ownRowErr_MINOR_DISABLED: '18 से कम उम्र के सदस्य नहीं जोड़े जा सकते।',
  ownRowErr_JOINED_ON_REQUIRED: 'जुड़ने की तारीख़ नहीं है।',
  ownRowErr_JOINED_ON_INVALID:
    'जुड़ने की तारीख़ YYYY-MM-DD में लिखी होनी चाहिए, या तारीख़ के रूप में फ़ॉर्मैट किया हुआ सेल होना चाहिए।',
  ownRowErr_EXTERNAL_ID_TOO_LONG: 'बाहरी ID 64 अक्षरों से लंबी है।',
  ownRowErr_TAGS_INVALID: 'टैग: ज़्यादा से ज़्यादा 10, हर एक 40 अक्षर तक।',
  ownRowErr_OPENING_DUE_INVALID:
    'शुरुआती बकाया सही राशि नहीं है। सिर्फ़ अंक लिखें, पैसे के लिए बिंदु के साथ (1500 या 1500.50, 1,500 या 1500,50 नहीं)।',
  ownRowErr_FINANCIAL_COLUMNS_NEED_OWNER_OR_MANAGER:
    'प्लान, तारीख़ें और शुरुआती बकाया के लिए मालिक या मैनेजर चाहिए।',
  ownRowErr_PLAN_UNKNOWN: 'इस कोड वाला कोई प्लान नहीं है।',
  ownRowErr_PLAN_AMBIGUOUS: 'इस कोड के एक से ज़्यादा प्लान हैं।',
  ownRowErr_PLAN_ARCHIVED: 'यह प्लान आर्काइव है।',
  ownRowErr_STARTS_ON_REQUIRED: 'प्लान के लिए शुरू होने की तारीख़ नहीं है।',
  ownRowErr_STARTS_ON_INVALID:
    'शुरू होने की तारीख़ YYYY-MM-DD में लिखी होनी चाहिए, या तारीख़ के रूप में फ़ॉर्मैट किया हुआ सेल होना चाहिए।',
  ownRowErr_STARTS_ON_NEEDS_PLAN: 'शुरू होने की तारीख़ के लिए प्लान कोड चाहिए।',
  ownRowErr_ENDS_ON_INVALID:
    'खत्म होने की तारीख़ YYYY-MM-DD में लिखी होनी चाहिए, या तारीख़ के रूप में फ़ॉर्मैट किया हुआ सेल होना चाहिए।',
  ownRowErr_ENDS_ON_NEEDS_PLAN: 'खत्म होने की तारीख़ के लिए प्लान कोड चाहिए।',
  ownRowErr_ENDS_BEFORE_START: 'खत्म होने की तारीख़ शुरू होने की तारीख़ के बाद की नहीं है।',
  ownRowErr_ROW_NUMBER_INVALID: 'पंक्ति संख्या सही नहीं है।',
  ownRowErr_VALUE_NOT_TEXT: 'एक सेल टेक्स्ट नहीं है।',
  ownRowErr_FINANCIAL_COLUMNS_IGNORED:
    'जाने-पहचाने सदस्य के लिए प्लान, तारीख़ें और शुरुआती बकाया छोड़े जाते हैं।',
  ownRowErr_PHONE_STORED_AS_NUMBER:
    'स्प्रेडशीट ने इस फ़ोन नंबर को गोल किए हुए अंक के रूप में सेव किया, इसलिए इसके अंक खो गए। फ़ोन कॉलम को Text फ़ॉर्मेट करके दोबारा भरें।',
  ownRowErr_PHONE_TOO_SHORT:
    'फ़ोन नंबर में अंक कम हैं। इसमें 6 से 9 से शुरू होने वाले 10 अंक चाहिए (आगे +91 या 0 हो तो चलेगा)।',
  ownRowErr_PHONE_TOO_LONG:
    'भारतीय मोबाइल नंबर के लिए फ़ोन नंबर में अंक ज़्यादा हैं। इसमें 6 से 9 से शुरू होने वाले 10 अंक चाहिए (आगे +91 या 0 हो तो चलेगा)।',
  ownRowErr_PHONE_BAD_START: 'फ़ोन नंबर 6, 7, 8 या 9 से शुरू होना चाहिए (आगे के +91 या 0 के बाद)।',
  ownRowErr_PHONE_NOT_DIGITS:
    'फ़ोन नंबर में अक्षर या चिह्न हैं। सिर्फ़ अंक लिखें (स्पेस, डैश, बिंदु, कोष्ठक और शुरू में +91 चलेगा)।',
  ownImportRowPhone: 'सेव होने वाला फ़ोन: {phone}',
} as const;
