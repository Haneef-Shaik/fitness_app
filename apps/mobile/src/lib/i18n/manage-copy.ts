/**
 * Copy for managing what a member owns (AP-1): the manage sheet, rename, duplicate, archive, restore and delete of programmes,
 * plan days, custom exercises and custom foods, and the similar-name warning. Spread into en.ts and hi.ts, so the parity test
 * covers every key. The Hindi is unreviewed (OW-13).
 */
export const manageEn = {
  manageButton: 'Manage',
  manageSheetTitle: 'Manage {name}',
  manageRename: 'Rename',
  manageRenameHint: 'Change the name. Everything else stays.',
  manageDuplicate: 'Make a copy',
  manageDuplicateHint: 'A new one you can change without touching this.',
  manageArchive: 'Archive',
  manageArchiveHint: 'Hide it for now. Your history stays and you can restore it.',
  manageRestore: 'Restore',
  manageRestoreHint: 'Bring it back.',
  manageDelete: 'Delete',
  manageDeleteHint: 'Remove it for good. Only works if nothing uses it yet.',
  manageDeleteConfirm: 'Delete',
  manageArchiveInstead: 'Archive instead',
  manageInUseTitle: 'Can’t delete this',
  manageKeep: 'Keep it',
  manageRenameTitle: 'Rename',
  manageNameLabel: 'Name',
  manageNameNeeded: 'Enter a name of 1 to 100 characters.',
  manageSave: 'Save name',
  manageCopyName: '{name} (copy)',
  manageDeleteFailed: 'Could not delete. Check your connection and try again.',
  // Programmes
  manageDeleteProgrammeTitle: 'Delete this programme?',
  manageDeleteProgrammeBody:
    'This removes {name} and its planned days for good. It only works if you have never started a workout from it. Otherwise archive it, which keeps your history.',
  manageInUseProgramme:
    'You have workouts started from this programme, so it can’t be deleted. Archive it instead: your history stays and it leaves your list.',
  manageProgrammeDeleted: 'Programme deleted',
  // Plan days
  manageDayTitle: 'Manage day',
  manageDayLabel: 'Manage day {name}',
  manageArchivedDays: 'Archived days',
  manageArchivedDaysNote: 'Not offered to start and not planned. Restore a day to use it again.',
  manageArchiveDayTitle: 'Archive this day?',
  manageArchiveDayBody:
    'Future planned days of {name} are cancelled and it is no longer offered to start. It stays in the programme and you can restore it.',
  manageRestoreDayTitle: 'Restore this day?',
  manageRestoreDayBody:
    '{name} comes back into the programme. Days already cancelled stay cancelled.',
  manageDeleteDayTitle: 'Delete this day?',
  manageDeleteDayBody:
    'This removes {name} and its exercises from the programme and cancels its future planned days. Workouts you already did keep their own copy.',
  manageDayDuplicateSuffix: '{name} (copy)',
  // Custom exercises
  manageDeleteExerciseTitle: 'Delete this exercise?',
  manageDeleteExerciseBody:
    'This removes {name} and every version of it for good. It only works if no programme, workout or goal uses it. Otherwise archive it.',
  manageInUseExercise:
    'This exercise is used in a programme, a workout or a goal, so it can’t be deleted. Archive it instead: your history stays and it leaves the picker.',
  manageArchiveExerciseTitle: 'Archive this exercise?',
  manageArchiveExerciseBody:
    '{name} leaves the exercise picker. Workouts and programmes that already use it keep it, and you can restore it any time.',
  // Custom foods
  manageRestoreTitle: 'Restore this?',
  manageRestoreBody: '{name} comes back and can be used again.',
  manageDeleteFoodTitle: 'Delete this food?',
  manageDeleteFoodBody:
    'This removes {name} for good. It only works if no meal or recipe uses it. Otherwise archive it.',
  manageInUseFood:
    'This food is in a meal or a recipe, so it can’t be deleted. Archive it instead: your diary stays and it leaves search.',
  manageArchiveFoodTitle: 'Archive this food?',
  manageArchiveFoodBody:
    '{name} leaves search and can’t be added to new meals. Meals that already use it keep it, and you can restore it any time.',
  manageFoodArchivedChip: 'Archived',
  manageFoodArchivedEmptyTitle: 'Nothing archived',
  manageFoodArchivedEmptyBody: 'Foods you archive show up here, so you can restore them.',
  manageFoodArchivedNote: 'Archived foods can’t be added to a meal. Open one to restore it.',
  // Similar exercise names (PRD 6.1)
  manageSimilarExact: 'You already have an exercise called “{name}”. You can still save this one.',
  manageSimilarNear: 'This looks like “{name}”, which already exists. You can still save this one.',
  manageSimilarArchived: '“{name}” is archived. Restore it instead of making a second one?',
  manageSimilarOpen: 'Open it',
} as const;

export const manageHi = {
  manageButton: 'प्रबंधित करें',
  manageSheetTitle: '{name} प्रबंधित करें',
  manageRename: 'नाम बदलें',
  manageRenameHint: 'सिर्फ़ नाम बदलेगा। बाकी सब वैसा ही रहेगा।',
  manageDuplicate: 'कॉपी बनाएँ',
  manageDuplicateHint: 'एक नई कॉपी, जिसे बदलने से यह नहीं बदलेगा।',
  manageArchive: 'आर्काइव करें',
  manageArchiveHint: 'अभी के लिए छिपाएँ। आपका इतिहास बना रहेगा और आप इसे वापस ला सकते हैं।',
  manageRestore: 'वापस लाएँ',
  manageRestoreHint: 'इसे वापस लाएँ।',
  manageDelete: 'मिटाएँ',
  manageDeleteHint: 'हमेशा के लिए हटाएँ। तभी चलेगा जब इसे अभी कोई इस्तेमाल न कर रहा हो।',
  manageDeleteConfirm: 'मिटाएँ',
  manageArchiveInstead: 'इसकी जगह आर्काइव करें',
  manageInUseTitle: 'इसे मिटा नहीं सकते',
  manageKeep: 'रहने दें',
  manageRenameTitle: 'नाम बदलें',
  manageNameLabel: 'नाम',
  manageNameNeeded: '1 से 100 अक्षरों का नाम लिखें।',
  manageSave: 'नाम सेव करें',
  manageCopyName: '{name} (कॉपी)',
  manageDeleteFailed: 'मिटा नहीं सके। कनेक्शन जाँचें और फिर कोशिश करें।',
  manageDeleteProgrammeTitle: 'यह प्रोग्राम मिटाएँ?',
  manageDeleteProgrammeBody:
    'इससे {name} और उसके तय दिन हमेशा के लिए हट जाएँगे। यह तभी चलेगा जब आपने इससे कभी कोई वर्कआउट शुरू न किया हो। नहीं तो इसे आर्काइव करें, इससे आपका इतिहास बना रहता है।',
  manageInUseProgramme:
    'इस प्रोग्राम से आपके वर्कआउट शुरू हुए हैं, इसलिए इसे मिटाया नहीं जा सकता। इसकी जगह आर्काइव करें: इतिहास बना रहेगा और यह आपकी सूची से हट जाएगा।',
  manageProgrammeDeleted: 'प्रोग्राम मिटा दिया गया',
  manageDayTitle: 'दिन प्रबंधित करें',
  manageDayLabel: 'दिन प्रबंधित करें: {name}',
  manageArchivedDays: 'आर्काइव किए दिन',
  manageArchivedDaysNote:
    'शुरू करने के लिए नहीं दिखते और तय नहीं होते। फिर से इस्तेमाल के लिए दिन वापस लाएँ।',
  manageArchiveDayTitle: 'यह दिन आर्काइव करें?',
  manageArchiveDayBody:
    '{name} के आगे के तय दिन रद्द हो जाएँगे और यह शुरू करने के लिए नहीं दिखेगा। यह प्रोग्राम में रहेगा और आप इसे वापस ला सकते हैं।',
  manageRestoreDayTitle: 'यह दिन वापस लाएँ?',
  manageRestoreDayBody:
    '{name} प्रोग्राम में वापस आ जाएगा। जो दिन रद्द हो चुके हैं, वे रद्द ही रहेंगे।',
  manageDeleteDayTitle: 'यह दिन मिटाएँ?',
  manageDeleteDayBody:
    'इससे {name} और उसके अभ्यास प्रोग्राम से हट जाएँगे और उसके आगे के तय दिन रद्द हो जाएँगे। जो वर्कआउट आप कर चुके हैं, उनकी अपनी कॉपी बनी रहती है।',
  manageDayDuplicateSuffix: '{name} (कॉपी)',
  manageDeleteExerciseTitle: 'यह अभ्यास मिटाएँ?',
  manageDeleteExerciseBody:
    'इससे {name} और उसके सभी संस्करण हमेशा के लिए हट जाएँगे। यह तभी चलेगा जब कोई प्रोग्राम, वर्कआउट या लक्ष्य इसे इस्तेमाल न करता हो। नहीं तो आर्काइव करें।',
  manageInUseExercise:
    'यह अभ्यास किसी प्रोग्राम, वर्कआउट या लक्ष्य में इस्तेमाल हो रहा है, इसलिए मिटाया नहीं जा सकता। इसकी जगह आर्काइव करें: इतिहास बना रहेगा और यह चुनाव सूची से हट जाएगा।',
  manageArchiveExerciseTitle: 'यह अभ्यास आर्काइव करें?',
  manageArchiveExerciseBody:
    '{name} अभ्यास चुनने की सूची से हट जाएगा। जिन वर्कआउट और प्रोग्राम में यह पहले से है, उनमें बना रहेगा, और आप इसे कभी भी वापस ला सकते हैं।',
  manageRestoreTitle: 'इसे वापस लाएँ?',
  manageRestoreBody: '{name} वापस आ जाएगा और फिर इस्तेमाल हो सकेगा।',
  manageDeleteFoodTitle: 'यह खाना मिटाएँ?',
  manageDeleteFoodBody:
    'इससे {name} हमेशा के लिए हट जाएगा। यह तभी चलेगा जब कोई भोजन या रेसिपी इसे इस्तेमाल न करती हो। नहीं तो आर्काइव करें।',
  manageInUseFood:
    'यह खाना किसी भोजन या रेसिपी में है, इसलिए मिटाया नहीं जा सकता। इसकी जगह आर्काइव करें: डायरी बनी रहेगी और यह खोज से हट जाएगा।',
  manageArchiveFoodTitle: 'यह खाना आर्काइव करें?',
  manageArchiveFoodBody:
    '{name} खोज से हट जाएगा और नए भोजन में नहीं जुड़ेगा। जिन भोजनों में यह पहले से है, उनमें बना रहेगा, और आप इसे कभी भी वापस ला सकते हैं।',
  manageFoodArchivedChip: 'आर्काइव किए',
  manageFoodArchivedEmptyTitle: 'कुछ आर्काइव नहीं है',
  manageFoodArchivedEmptyBody:
    'जो खाने आप आर्काइव करेंगे वे यहाँ दिखेंगे, ताकि आप उन्हें वापस ला सकें।',
  manageFoodArchivedNote: 'आर्काइव किए खाने भोजन में नहीं जुड़ते। वापस लाने के लिए खोलें।',
  manageSimilarExact: 'आपके पास “{name}” नाम का अभ्यास पहले से है। फिर भी आप इसे सेव कर सकते हैं।',
  manageSimilarNear: 'यह “{name}” जैसा लगता है, जो पहले से है। फिर भी आप इसे सेव कर सकते हैं।',
  manageSimilarArchived: '“{name}” आर्काइव है। दूसरा बनाने की जगह उसे वापस लाएँ?',
  manageSimilarOpen: 'उसे खोलें',
} as const;
