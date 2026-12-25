/**
 * Copy for editing a finished workout (AP-2, F-04): the draft screen, its banner, the removed-set marks and the saved result.
 * Spread into en.ts and hi.ts, so the parity test covers every key. The Hindi is unreviewed (OW-13).
 */
export const sessionEditEn = {
  sessionEditButton: 'Edit workout',
  sessionEditTitle: 'Edit · {name}',
  sessionEditBannerTitle: 'Your totals and bests update when you save',
  sessionEditBannerBody:
    'The day, start and end stay as they are. If those are wrong, use Change times instead.',
  sessionEditRepsLabel: 'Reps, set {n}',
  sessionEditLoadLabel: '{unit}, set {n}',
  sessionEditRemove: 'Remove set {n}',
  sessionEditRestore: 'Put set {n} back',
  sessionEditRemovedNote: 'Removed when you save',
  sessionEditPutBack: 'Put back',
  sessionEditDetails: 'More details',
  sessionEditInvalid:
    'Check the marked sets. Reps are whole numbers from 1, and weight is 0 or more.',
  sessionEditDirty: 'Changes not saved yet',
  sessionEditNoSets: 'This workout has no sets left to edit.',
  sessionEditSavedTitle: 'Saved',
  sessionEditSavedBody:
    'Your totals and bests now include these changes. The day, start and end didn’t change.',
  sessionEditVolumeLine: 'Total weight lifted: {before} to {after}',
  sessionEditSetsLine: 'Sets: {before} to {after}',
  sessionEditRecordMoved: '{name}: best estimated max {before} to {after}',
  sessionEditRecordSame: '{name}: best estimated max still {value}',
  sessionEditKept: 'Same as before: {date}, {start} to {end}, {duration}',
  sessionEditLeaveTitle: 'Leave without saving?',
  sessionEditLeaveBody: 'Your changes to this workout are not saved yet and will be lost.',
  sessionEditLeaveDiscard: 'Discard changes',
  sessionEditLeaveKeep: 'Keep editing',
} as const;

export const sessionEditHi = {
  sessionEditButton: 'वर्कआउट बदलें',
  sessionEditTitle: 'बदलें · {name}',
  sessionEditBannerTitle: 'सेव करते ही आपके कुल और रिकॉर्ड अपडेट हो जाते हैं',
  sessionEditBannerBody:
    'दिन, शुरू और अंत वैसे ही रहते हैं। वे ग़लत हों तो “समय बदलें” इस्तेमाल करें।',
  sessionEditRepsLabel: 'रेप्स, सेट {n}',
  sessionEditLoadLabel: '{unit}, सेट {n}',
  sessionEditRemove: 'सेट {n} हटाएँ',
  sessionEditRestore: 'सेट {n} वापस रखें',
  sessionEditRemovedNote: 'सेव करने पर हट जाएगा',
  sessionEditPutBack: 'वापस रखें',
  sessionEditDetails: 'और विवरण',
  sessionEditInvalid:
    'चिह्नित सेट जाँचें। रेप्स 1 से शुरू होने वाली पूरी संख्या हो, और वज़न 0 या ज़्यादा।',
  sessionEditDirty: 'बदलाव अभी सेव नहीं हुए',
  sessionEditNoSets: 'इस वर्कआउट में बदलने के लिए कोई सेट नहीं बचा।',
  sessionEditSavedTitle: 'सेव हो गया',
  sessionEditSavedBody:
    'आपके कुल और रिकॉर्ड में अब ये बदलाव शामिल हैं। दिन, शुरू और अंत नहीं बदले।',
  sessionEditVolumeLine: 'कुल उठाया वज़न: {before} से {after}',
  sessionEditSetsLine: 'सेट: {before} से {after}',
  sessionEditRecordMoved: '{name}: सबसे अच्छा अनुमानित अधिकतम {before} से {after}',
  sessionEditRecordSame: '{name}: सबसे अच्छा अनुमानित अधिकतम अब भी {value}',
  sessionEditKept: 'पहले जैसा ही: {date}, {start} से {end}, {duration}',
  sessionEditLeaveTitle: 'बिना सेव किए छोड़ें?',
  sessionEditLeaveBody: 'इस वर्कआउट के बदलाव अभी सेव नहीं हुए हैं और खो जाएँगे।',
  sessionEditLeaveDiscard: 'बदलाव छोड़ें',
  sessionEditLeaveKeep: 'बदलते रहें',
} as const;
