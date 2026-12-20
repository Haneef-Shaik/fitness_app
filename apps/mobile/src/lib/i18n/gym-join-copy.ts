/**
 * Copy for joining a gym, the member's gym card and gym permissions (G18.app; screens A-13a/b, A-14, N-01, N-04, N-05, N-10).
 * There is nothing here about a trainer, body sharing, diet or health sharing: gym staff never read private health data (PRD 16.1).
 * The Hindi is unreviewed (OW-13) and was written for these screens only.
 */
export const gymJoinEn = {
  joinTitle: 'Join your gym',
  joinIntro: 'Enter the code in the message your gym sent you.',
  joinCodeLabel: 'Invite code',
  joinCodeHint: 'Letters and numbers, like ABCD-EFGH-JKLM.',
  joinCodePlaceholder: 'ABCD-EFGH-JKLM',
  joinCodeShape: 'That code doesn’t look right. Check the message from your gym.',
  joinContinue: 'Continue',
  joinNotNow: 'Not now',
  joinChecking: 'Checking your code',
  joinInvalid: 'We couldn’t find that code. Check it, or ask your gym to send a new one.',
  joinExpired: 'This invite has expired. Ask your gym to send a new one.',
  joinRateLimited: 'Too many tries. Wait a few minutes, then try again.',
  joinNotActive: 'Finish setting up your account first, then enter the code.',
  joinPreviewTitle: 'Join {gym}?',
  joinPreviewIntro: 'You are invited to join {gym} on FitLog.',
  joinKeepsTitle: 'What the gym keeps',
  joinKeepsBody:
    'Your membership, payments, receipts and visits at this gym: the records it already holds for you.',
  joinPrivateTitle: 'What stays private',
  joinPrivateBody:
    'Your workouts, food, body measurements, goals and photos. The gym’s staff can never see them.',
  joinAdultNote:
    'Joining is for adults, 18 and over. Your age comes from the date of birth in your account.',
  joinPhoneNote:
    'The invite works only for the phone number your gym has on file, once it is verified on this account.',
  joinConfirm: 'Join {gym}',
  joinJoining: 'Joining',
  joinTryAnother: 'Try another code',
  joinRefusedUnverifiedTitle: 'Verify your phone first',
  joinRefusedUnverifiedBody:
    'Sign in with the phone number your gym has for you, using a one-time code, then enter the invite again.',
  joinRefusedMismatchTitle: 'This invite is for a different number',
  joinRefusedMismatchBody:
    'The verified phone on your account is not the one your gym has on file. Ask the gym to correct it, or sign in with that number.',
  joinRefusedAdultTitle: 'Joining is for adults',
  joinRefusedAdultBody:
    'Gym membership through FitLog is for people 18 and over. Your own FitLog stays just as it is.',
  joinRefusedContactTitle: 'Please contact your gym',
  joinRefusedContactBody: 'This invite can’t be used here. Ask your gym for help.',
  joinRefusedDuplicateTitle: 'You are already linked at this gym',
  joinRefusedDuplicateBody:
    'This account is already connected to a different member record. Ask your gym to sort it out.',
  joinDoneTitle: 'You are in at {gym}',
  joinDoneBody:
    'Your gym card is ready. You can review what the gym can do at any time under Gym permissions.',
  joinOpenCard: 'Open my gym card',
  joinHaveInvite: 'I have a gym invite',
  joinEnterCode: 'Enter invite code',
  joinFromSwitcher: 'Join with an invite code',
  gymLinkErrOffline: 'No connection. Check it and try again.',
  gymLinkErrGeneral: 'Something went wrong. Try again.',
  cardMemberLine: 'Member #{number}',
  cardMembershipActive: 'Active until {date}',
  cardMembershipUpcoming: 'Starts {date}',
  cardMembershipEnded: 'Ended {date}',
  cardMembershipCancelled: 'Cancelled',
  cardNoMembership: 'No membership yet. Ask the front desk.',
  cardNothingDue: 'Nothing due',
  cardNoReceipts: 'No receipts yet.',
  cardReceiptRow: '{number} · {amount}',
  cardFreezeRow: '{start} to {end} · {status}',
  cardPermissions: 'Gym permissions',
  cardPermissionsHint: 'What {gym} can do, and how to leave.',
  cardLeftTitle: 'You are no longer linked to this gym',
  cardLeftBody: 'Your own FitLog is untouched. You can join again with a new invite.',
  permTitle: 'Gym permissions',
  permGymTitle: 'The gym’s records',
  permGymBody:
    '{gym} owns your register entry, membership, payments, receipts and visits. It keeps them for its own accounts and can correct them.',
  permPrivateTitle: 'Your private data',
  permPrivateBody:
    'Your workouts, food, body measurements, goals and photos belong to you. The owner, managers and front desk of {gym} can never read or change them, and nothing in this app turns that on.',
  permMessagesTitle: 'Gym messages',
  permMessagesBody:
    'Receipts and renewal reminders from {gym} by SMS or WhatsApp. They are not marketing. Turn off to stop them.',
  permSince: 'Linked since {date}',
  permLeaveTitle: 'Leave this gym',
  permLeaveBody:
    'This ends the link to {gym}. The gym keeps its own records of your membership and payments. Your own FitLog data is untouched, and you can join again with a new invite.',
  permLeave: 'Leave {gym}',
  permLeaveConfirmTitle: 'Leave {gym}?',
  permLeaveConfirmBody: 'The link ends now. The gym keeps its own records.',
  permLeaveConfirm: 'Leave gym',
  permStay: 'Stay linked',
  paymentReferenceMemberVisible: 'The member sees this reference on their receipt.',
  paymentNoteStaffOnly: 'Staff only. The member never sees this note.',
} as const;

export const gymJoinHi = {
  joinTitle: 'अपने जिम से जुड़ें',
  joinIntro: 'आपके जिम ने जो संदेश भेजा है, उसमें दिया कोड डालें।',
  joinCodeLabel: 'इनवाइट कोड',
  joinCodeHint: 'अक्षर और अंक, जैसे ABCD-EFGH-JKLM।',
  joinCodePlaceholder: 'ABCD-EFGH-JKLM',
  joinCodeShape: 'यह कोड सही नहीं लगता। अपने जिम का संदेश दोबारा देखें।',
  joinContinue: 'आगे बढ़ें',
  joinNotNow: 'अभी नहीं',
  joinChecking: 'आपका कोड जाँचा जा रहा है',
  joinInvalid: 'यह कोड नहीं मिला। इसे जाँचें, या जिम से नया कोड भेजने को कहें।',
  joinExpired: 'यह इनवाइट खत्म हो चुका है। जिम से नया भेजने को कहें।',
  joinRateLimited: 'बहुत ज़्यादा कोशिशें हुईं। कुछ मिनट रुकें, फिर दोबारा करें।',
  joinNotActive: 'पहले अपना खाता पूरा सेट करें, फिर कोड डालें।',
  joinPreviewTitle: '{gym} से जुड़ें?',
  joinPreviewIntro: 'आपको FitLog पर {gym} से जुड़ने का न्योता मिला है।',
  joinKeepsTitle: 'जिम क्या रखता है',
  joinKeepsBody:
    'इस जिम में आपकी सदस्यता, भुगतान, रसीदें और विज़िट: वही रिकॉर्ड जो जिम के पास आपके लिए पहले से हैं।',
  joinPrivateTitle: 'क्या निजी रहता है',
  joinPrivateBody:
    'आपकी वर्कआउट, खाना, शरीर की माप, लक्ष्य और फ़ोटो। जिम का स्टाफ़ इन्हें कभी नहीं देख सकता।',
  joinAdultNote:
    'जुड़ना केवल वयस्कों, यानी 18 और उससे ऊपर के लिए है। आपकी उम्र आपके खाते की जन्मतिथि से ली जाती है।',
  joinPhoneNote:
    'इनवाइट केवल उसी फ़ोन नंबर पर चलता है जो जिम के पास दर्ज है, जब वह इस खाते पर सत्यापित हो।',
  joinConfirm: '{gym} से जुड़ें',
  joinJoining: 'जोड़ा जा रहा है',
  joinTryAnother: 'दूसरा कोड आज़माएँ',
  joinRefusedUnverifiedTitle: 'पहले अपना फ़ोन सत्यापित करें',
  joinRefusedUnverifiedBody:
    'जिम के पास जो फ़ोन नंबर है, उससे एक बार वाले कोड के साथ साइन इन करें, फिर इनवाइट दोबारा डालें।',
  joinRefusedMismatchTitle: 'यह इनवाइट किसी दूसरे नंबर के लिए है',
  joinRefusedMismatchBody:
    'आपके खाते का सत्यापित फ़ोन वह नहीं है जो जिम के पास दर्ज है। जिम से उसे ठीक करने को कहें, या उसी नंबर से साइन इन करें।',
  joinRefusedAdultTitle: 'जुड़ना केवल वयस्कों के लिए है',
  joinRefusedAdultBody:
    'FitLog से जिम की सदस्यता 18 और उससे ऊपर के लोगों के लिए है। आपका अपना FitLog जैसा है वैसा ही रहेगा।',
  joinRefusedContactTitle: 'कृपया अपने जिम से संपर्क करें',
  joinRefusedContactBody: 'यह इनवाइट यहाँ इस्तेमाल नहीं हो सकता। जिम से मदद लें।',
  joinRefusedDuplicateTitle: 'आप इस जिम से पहले ही जुड़े हैं',
  joinRefusedDuplicateBody:
    'यह खाता पहले से किसी दूसरे सदस्य रिकॉर्ड से जुड़ा है। जिम से इसे ठीक करने को कहें।',
  joinDoneTitle: '{gym} में आपका स्वागत है',
  joinDoneBody:
    'आपका जिम कार्ड तैयार है। जिम क्या कर सकता है, यह आप कभी भी जिम अनुमतियों में देख सकते हैं।',
  joinOpenCard: 'मेरा जिम कार्ड खोलें',
  joinHaveInvite: 'मेरे पास जिम का इनवाइट है',
  joinEnterCode: 'इनवाइट कोड डालें',
  joinFromSwitcher: 'इनवाइट कोड से जुड़ें',
  gymLinkErrOffline: 'कनेक्शन नहीं है। जाँचें और दोबारा करें।',
  gymLinkErrGeneral: 'कुछ गड़बड़ हुई। दोबारा कोशिश करें।',
  cardMemberLine: 'सदस्य #{number}',
  cardMembershipActive: '{date} तक चालू',
  cardMembershipUpcoming: '{date} से शुरू',
  cardMembershipEnded: '{date} को खत्म',
  cardMembershipCancelled: 'रद्द',
  cardNoMembership: 'अभी कोई सदस्यता नहीं है। फ़्रंट डेस्क से पूछें।',
  cardNothingDue: 'कुछ बकाया नहीं',
  cardNoReceipts: 'अभी कोई रसीद नहीं।',
  cardReceiptRow: '{number} · {amount}',
  cardFreezeRow: '{start} से {end} · {status}',
  cardPermissions: 'जिम अनुमतियाँ',
  cardPermissionsHint: '{gym} क्या कर सकता है, और जिम कैसे छोड़ें।',
  cardLeftTitle: 'आप अब इस जिम से जुड़े नहीं हैं',
  cardLeftBody: 'आपका अपना FitLog जैसा था वैसा ही है। नए इनवाइट से आप फिर जुड़ सकते हैं।',
  permTitle: 'जिम अनुमतियाँ',
  permGymTitle: 'जिम के रिकॉर्ड',
  permGymBody:
    '{gym} आपकी रजिस्टर एंट्री, सदस्यता, भुगतान, रसीदें और विज़िट का मालिक है। वह इन्हें अपने हिसाब-किताब के लिए रखता है और सुधार सकता है।',
  permPrivateTitle: 'आपका निजी डेटा',
  permPrivateBody:
    'आपकी वर्कआउट, खाना, शरीर की माप, लक्ष्य और फ़ोटो आपकी अपनी हैं। {gym} के मालिक, मैनेजर और फ़्रंट डेस्क इन्हें कभी न पढ़ सकते हैं, न बदल सकते हैं, और इस ऐप में ऐसा कुछ चालू करने का तरीका नहीं है।',
  permMessagesTitle: 'जिम के संदेश',
  permMessagesBody:
    '{gym} की रसीदें और नवीनीकरण की याद, SMS या WhatsApp पर। ये प्रचार नहीं हैं। रोकने के लिए बंद करें।',
  permSince: '{date} से जुड़े',
  permLeaveTitle: 'यह जिम छोड़ें',
  permLeaveBody:
    'इससे {gym} से जुड़ाव खत्म हो जाता है। जिम आपकी सदस्यता और भुगतान के अपने रिकॉर्ड रखता है। आपका अपना FitLog डेटा वैसा ही रहता है, और आप नए इनवाइट से फिर जुड़ सकते हैं।',
  permLeave: '{gym} छोड़ें',
  permLeaveConfirmTitle: '{gym} छोड़ें?',
  permLeaveConfirmBody: 'जुड़ाव अभी खत्म हो जाएगा। जिम अपने रिकॉर्ड रखता है।',
  permLeaveConfirm: 'जिम छोड़ें',
  permStay: 'जुड़े रहें',
  paymentReferenceMemberVisible: 'सदस्य अपनी रसीद पर यह संदर्भ देखता है।',
  paymentNoteStaffOnly: 'केवल स्टाफ़ के लिए। सदस्य यह नोट कभी नहीं देखता।',
} as const;
