/**
 * Copy for editing a finished workout (AP-2, F-04): the draft screen, its banner, the removed-set marks and the saved result.
 * Spread into en.ts and hi.ts, so the parity test covers every key. The Hindi is unreviewed (OW-13).
 */
export const sessionEditEn = {
  sessionEditButton: 'Edit workout',
  sessionEditTitle: 'Edit · {name}',
  sessionEditBannerTitle: 'Records, totals and planned credit recompute when you save',
  sessionEditBannerBody:
    'The start, end and duration stay as they were. Use Change times if the time itself is wrong.',
  sessionEditRepsLabel: 'Reps, set {n}',
  sessionEditLoadLabel: '{unit}, set {n}',
  sessionEditRemove: 'Remove set {n}',
  sessionEditRestore: 'Put set {n} back',
  sessionEditRemovedNote: 'Removed when you save',
  sessionEditPutBack: 'Put back',
  sessionEditDetails: 'More details',
  sessionEditInvalid:
    'Check the marked sets. Reps are a whole number from 1; the load is 0 or more.',
  sessionEditDirty: 'Changes not saved yet',
  sessionEditNoSets: 'This workout has no sets left to edit.',
  sessionEditSavedTitle: 'Saved',
  sessionEditSavedBody:
    'Your totals and records now count these changes. The start, end and duration did not move.',
  sessionEditVolumeLine: 'Volume {before} to {after}',
  sessionEditSetsLine: 'Working sets {before} to {after}',
  sessionEditRecordMoved: '{name} best e1RM {before} to {after}',
  sessionEditRecordSame: '{name} best e1RM stays {value}',
  sessionEditKept: 'Kept: {date}, {start} to {end}, {duration}',
  sessionEditLeaveTitle: 'Leave without saving?',
  sessionEditLeaveBody: 'Your changes to this workout are not saved yet and will be lost.',
  sessionEditLeaveDiscard: 'Discard changes',
  sessionEditLeaveKeep: 'Keep editing',
} as const;

export const sessionEditHi = {
  sessionEditButton: 'वर्कआउट बदलें',
  sessionEditTitle: 'बदलें · {name}',
  sessionEditBannerTitle: 'सेव करते ही रिकॉर्ड, कुल और तय क्रेडिट दोबारा गिने जाते हैं',
  sessionEditBannerBody:
    'शुरू, अंत और अवधि जैसी थी वैसी रहती है। समय ही ग़लत हो तो “समय बदलें” इस्तेमाल करें।',
  sessionEditRepsLabel: 'रेप्स, सेट {n}',
  sessionEditLoadLabel: '{unit}, सेट {n}',
  sessionEditRemove: 'सेट {n} हटाएँ',
  sessionEditRestore: 'सेट {n} वापस रखें',
  sessionEditRemovedNote: 'सेव करने पर हट जाएगा',
  sessionEditPutBack: 'वापस रखें',
  sessionEditDetails: 'और विवरण',
  sessionEditInvalid:
    'चिह्नित सेट जाँचें। रेप्स 1 से शुरू होने वाली पूरी संख्या हो; वज़न 0 या उससे ज़्यादा।',
  sessionEditDirty: 'बदलाव अभी सेव नहीं हुए',
  sessionEditNoSets: 'इस वर्कआउट में बदलने के लिए कोई सेट नहीं बचा।',
  sessionEditSavedTitle: 'सेव हो गया',
  sessionEditSavedBody:
    'आपके कुल और रिकॉर्ड अब इन बदलावों को गिनते हैं। शुरू, अंत और अवधि नहीं हिले।',
  sessionEditVolumeLine: 'वॉल्यूम {before} से {after}',
  sessionEditSetsLine: 'वर्किंग सेट {before} से {after}',
  sessionEditRecordMoved: '{name} का सबसे अच्छा e1RM {before} से {after}',
  sessionEditRecordSame: '{name} का सबसे अच्छा e1RM {value} ही रहा',
  sessionEditKept: 'वैसा ही: {date}, {start} से {end}, {duration}',
  sessionEditLeaveTitle: 'बिना सेव किए छोड़ें?',
  sessionEditLeaveBody: 'इस वर्कआउट के बदलाव अभी सेव नहीं हुए हैं और खो जाएँगे।',
  sessionEditLeaveDiscard: 'बदलाव छोड़ें',
  sessionEditLeaveKeep: 'बदलते रहें',
} as const;
