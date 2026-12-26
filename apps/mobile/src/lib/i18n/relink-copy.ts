/**
 * Copy for moving a finished workout to another planned day (AP-2.relink, F-03): the sheet, the week preview, the offline note and the
 * pending, conflict and rejected panels. Spread into en.ts and hi.ts, so the parity test covers every key. The Hindi is unreviewed (OW-13).
 */
export const relinkEn = {
  relinkButton: 'Move to another day',
  relinkTitle: 'Move this workout to another day',
  relinkIntro:
    'Pick the planned day this workout really belonged to. Nothing is overwritten: a day that already has a workout is not offered.',
  relinkNowOn: 'Counts toward {day}, {date}',
  relinkNowNone: 'Not counted toward a planned day yet',
  relinkChoices: 'Days this workout can count toward',
  relinkStatusMissed: 'Missed',
  relinkStatusPending: 'Planned',
  relinkOptionSupporting: '{date} · {status}',
  relinkOptionLabel: '{day}, {date}, {status}',
  relinkHeldNote: 'Days that already have a workout are not offered.',
  relinkEmptyTitle: 'No other day fits',
  relinkEmptyBody:
    'A workout can move to a planned day that is free and not cancelled, on the date of the workout or up to 7 days before it.',
  relinkPreviewTitle: 'What changes',
  relinkWeekLine: 'Week of {from} to {to}: {before} to {after}',
  relinkAdherence: '{percent}% ({done} of {due} days)',
  relinkAdherenceNone: 'nothing due yet',
  relinkOldMissed: '{day}, {date} goes back to Missed.',
  relinkOldPending: '{day}, {date} goes back to Planned.',
  relinkNewDone: '{day}, {date} is marked done.',
  relinkNewDoneLate: '{day}, {date} is marked done late.',
  relinkConfirm: 'Move workout',
  relinkOfflineTitle: 'You are offline',
  relinkOfflineBody:
    'Your move is saved on this phone and sent when you are back online. If the day has been taken by then, you will be asked to choose again. Nothing is lost.',
  relinkOnlineNote:
    'It is sent to your account now. If the day was taken in the meantime, you choose again.',
  relinkPendingTitle: 'Move not saved to your account yet',
  relinkPendingBody: 'This workout will count toward {day}, {date} once it reaches your account.',
  relinkPendingOffline: 'It is kept on this phone and goes when you are back online.',
  relinkConflictTitle: 'That day already has a workout',
  relinkConflictBody:
    'Nothing was overwritten. Choose another day, or keep this workout where it was.',
  relinkChangedTitle: 'Your plan changed since you looked',
  relinkChangedBody:
    'The day or this workout changed somewhere else. Nothing was overwritten. Choose a day again, or keep this workout where it was.',
  relinkChooseAgain: 'Choose another day',
  relinkKeepWhere: 'Keep it where it was',
  relinkRejectedTitle: 'This move is not allowed',
  relinkRejectedCancelled: 'That day was cancelled.',
  relinkRejectedWindow:
    'A workout can only count toward a planned day on the date of the workout or up to 7 days before it.',
  relinkRejectedSame: 'The workout is already on that day.',
  relinkRejectedNotCompleted: 'Only a finished workout can move to another day.',
  relinkRejectedGone: 'That day or workout is no longer there.',
  relinkRejectedUnknown: 'Your account could not take this move.',
  relinkRemovedDay: 'Removed day',
} as const;

export const relinkHi = {
  relinkButton: 'दूसरे दिन पर ले जाएँ',
  relinkTitle: 'इस वर्कआउट को दूसरे दिन पर ले जाएँ',
  relinkIntro:
    'वह तय दिन चुनें जिसका यह वर्कआउट असल में था। कुछ भी मिटता नहीं: जिस दिन पर पहले से वर्कआउट है, वह दिखाया नहीं जाता।',
  relinkNowOn: '{day}, {date} में गिना जा रहा है',
  relinkNowNone: 'अभी किसी तय दिन में नहीं गिना गया',
  relinkChoices: 'ये दिन जिनमें यह वर्कआउट गिना जा सकता है',
  relinkStatusMissed: 'छूटा',
  relinkStatusPending: 'तय',
  relinkOptionSupporting: '{date} · {status}',
  relinkOptionLabel: '{day}, {date}, {status}',
  relinkHeldNote: 'जिन दिनों पर पहले से वर्कआउट है, वे नहीं दिखाए जाते।',
  relinkEmptyTitle: 'कोई और दिन नहीं बैठता',
  relinkEmptyBody:
    'वर्कआउट ऐसे तय दिन पर जा सकता है जो खाली हो और रद्द न हो, और वर्कआउट की तारीख़ पर या उससे 7 दिन पहले तक का हो।',
  relinkPreviewTitle: 'क्या बदलेगा',
  relinkWeekLine: '{from} से {to} का हफ़्ता: {before} से {after}',
  relinkAdherence: '{percent}% ({due} में से {done} दिन)',
  relinkAdherenceNone: 'अभी कुछ देय नहीं',
  relinkOldMissed: '{day}, {date} फिर से छूटा हो जाएगा।',
  relinkOldPending: '{day}, {date} फिर से तय हो जाएगा।',
  relinkNewDone: '{day}, {date} पूरा गिना जाएगा।',
  relinkNewDoneLate: '{day}, {date} देर से पूरा गिना जाएगा।',
  relinkConfirm: 'वर्कआउट ले जाएँ',
  relinkOfflineTitle: 'आप ऑफ़लाइन हैं',
  relinkOfflineBody:
    'आपका बदलाव इस फ़ोन पर सेव रहता है और नेट आने पर भेजा जाता है। तब तक वह दिन भर चुका हो तो आपसे फिर चुनने को कहा जाएगा। कुछ खोता नहीं।',
  relinkOnlineNote:
    'यह अभी आपके खाते में भेजा जाता है। बीच में वह दिन भर गया हो तो आप फिर चुनते हैं।',
  relinkPendingTitle: 'बदलाव अभी आपके खाते में सेव नहीं हुआ',
  relinkPendingBody: 'आपके खाते तक पहुँचते ही यह वर्कआउट {day}, {date} में गिना जाएगा।',
  relinkPendingOffline: 'यह इस फ़ोन पर रखा है और नेट आते ही जाएगा।',
  relinkConflictTitle: 'उस दिन पर पहले से वर्कआउट है',
  relinkConflictBody:
    'कुछ भी मिटाया नहीं गया। दूसरा दिन चुनें, या इस वर्कआउट को जहाँ था वहीं रहने दें।',
  relinkChangedTitle: 'देखने के बाद आपकी योजना बदल गई',
  relinkChangedBody:
    'वह दिन या यह वर्कआउट कहीं और बदल गया। कुछ भी मिटाया नहीं गया। फिर से दिन चुनें, या वर्कआउट को जहाँ था वहीं रहने दें।',
  relinkChooseAgain: 'दूसरा दिन चुनें',
  relinkKeepWhere: 'जहाँ था वहीं रहने दें',
  relinkRejectedTitle: 'यह बदलाव मुमकिन नहीं',
  relinkRejectedCancelled: 'वह दिन रद्द हो चुका है।',
  relinkRejectedWindow:
    'वर्कआउट सिर्फ़ ऐसे तय दिन में गिना जा सकता है जो वर्कआउट की तारीख़ पर या उससे 7 दिन पहले तक का हो।',
  relinkRejectedSame: 'वर्कआउट पहले से उसी दिन पर है।',
  relinkRejectedNotCompleted: 'सिर्फ़ पूरा हुआ वर्कआउट दूसरे दिन पर जा सकता है।',
  relinkRejectedGone: 'वह दिन या वर्कआउट अब नहीं है।',
  relinkRejectedUnknown: 'आपका खाता यह बदलाव नहीं ले सका।',
  relinkRemovedDay: 'हटाया गया दिन',
} as const;
