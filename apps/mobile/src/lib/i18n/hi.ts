import type { CopyKey } from './en';
import { appHi } from './app';
import { formatCopyHi } from './format-copy';
import { foodHi } from './food-copy';
import { micronutrientHi } from './micronutrient-copy';
import { foodAiHi } from './food-ai-copy';
import { proHi } from './pro-copy';
import { loggerHi } from './logger-copy';
import { progressionHi } from './progression-copy';
import { trainingHi } from './training-copy';
import { planHi } from './plan-copy';
import { progressHi } from './progress-copy';
import { statesHi } from './states-copy';
import { authHi } from './auth-copy';
import { dateHi } from './date-copy';
import { authCodeHi } from './auth-code-copy';
import { workspaceHi } from './workspace-copy';
import { gymOwnerHi } from './gym-owner-copy';
import { gymJoinHi } from './gym-join-copy';
import { gymChallengeHi } from './gym-challenge-copy';
import { gymVisitHi } from './gym-visit-copy';
import { settingsHi } from './settings-copy';
import { manageHi } from './manage-copy';
import { relinkHi } from './relink-copy';
import { bodyMapHi } from './body-map-copy';
import { barcodeHi } from './barcode-copy';
import { packagedHi } from './packaged-copy';
import { healthHi } from './health-copy';
import { sessionEditHi } from './session-edit-copy';
import { substitutionHi } from './substitution-copy';
import { importHi } from './import-copy';
import { widgetHi } from './widget-copy';
import { reportHi } from './report-copy';
import { updateHi } from './update-copy';
import { pushHi } from './push-copy';

export const hi = {
  ...appHi,
  ...formatCopyHi,
  ...statesHi,
  ...authHi,
  ...authCodeHi,
  ...dateHi,
  ...workspaceHi,
  ...gymOwnerHi,
  ...gymJoinHi,
  ...gymVisitHi,
  ...gymChallengeHi,
  ...foodHi,
  ...foodAiHi,
  ...proHi,
  ...micronutrientHi,
  ...loggerHi,
  ...progressionHi,
  ...trainingHi,
  ...planHi,
  ...progressHi,
  ...settingsHi,
  ...manageHi,
  ...sessionEditHi,
  ...substitutionHi,
  ...importHi,
  ...widgetHi,
  ...reportHi,
  ...updateHi,
  ...pushHi,
  ...relinkHi,
  ...bodyMapHi,
  ...barcodeHi,
  ...packagedHi,
  ...healthHi,
  appearance: 'दिखावट',
  appearanceIntro: 'अपना ध्यान बनाए रखें। चुनें कि आपके डिवाइस पर FitLog कैसा दिखे।',
  colorScheme: 'रंग थीम',
  system: 'डिवाइस की सेटिंग',
  systemDetail: 'डिवाइस की लाइट या डार्क सेटिंग अपनाएँ।',
  light: 'लाइट',
  lightDetail: 'दिन की रोशनी में भी साफ़ दिखे।',
  dark: 'डार्क',
  darkDetail: 'आँखों को आराम, जिम के लिए तैयार।',
  selected: 'चुना गया',
  preview: 'प्रीव्यू',
  previewTitle: 'हर हफ़्ते,\nथोड़ा और मज़बूत।',
  previewBody: 'अपने अगले अच्छे सेशन के लिए समय निकालें।',
  sampleAction: 'वर्कआउट शुरू करें',
  previewHint: 'यह सिर्फ़ एक उदाहरण है।',
  savedLocally: 'दिखावट की सेटिंग इस डिवाइस पर सेव होती है।',
  storageReadError: 'सेव की गई दिखावट लोड नहीं हुई। फिर से सेव करने के लिए थीम चुनें।',
  storageWriteError: 'थीम लागू है, लेकिन सेव नहीं हुई। फिर से सेव करें।',
  retrySave: 'दिखावट फिर से सेव करें',
  loading: 'आपकी दिखावट लोड हो रही है',
  componentGallery: 'कंपोनेंट गैलरी',
  galleryIntro: 'साझा कंट्रोल का डेवलपमेंट प्रीव्यू। नीचे की सामग्री उदाहरण है।',
  primaryButton: 'मुख्य कार्रवाई',
  secondaryButton: 'दूसरी कार्रवाई',
  disabledButton: 'कार्रवाई उपलब्ध नहीं है',
  loadingButton: 'सेव हो रहा है',
  exampleComplete: 'उदाहरण कार्रवाई पूरी हुई।',
  bodySample: 'अपनी ज़रूरतों के अनुसार रूटीन बनाएँ।',
  errorSample: 'सेव नहीं हुआ। कनेक्शन जाँचें और फिर कोशिश करें।',
  backToAppearance: 'दिखावट पर वापस जाएँ',
  notFound: 'पेज नहीं मिला',
  notFoundBody: 'यह पेज उपलब्ध नहीं है। हो सकता है वह हटा या हटाया गया हो।',
  kitTitle: 'कंपोनेंट किट',
  kitIntro: 'हर साझा कंपोनेंट, मौजूदा थीम में। सारी सामग्री उदाहरण है।',
  kitButtons: 'बटन',
  kitOutlineButton: 'आउटलाइन कार्रवाई',
  kitLogSet: 'सेट दर्ज करें',
  kitProgress: 'प्रगति',
  kitRestTimer: 'आराम टाइमर',
  kitRestFigure: '0:54',
  kitRestSpoken: '54 सेकंड बचे हैं',
  kitSyncLabel: 'सेट सिंक हो रहे हैं',
  kitProteinLabel: 'प्रोटीन',
  kitGramUnit: 'ग्राम',
  kitRestLess: '−15 सेकंड',
  kitRestMore: '+15 सेकंड',
  kitRestSkip: 'छोड़ें',
  kitUnits: 'इकाइयाँ',
  kitKg: 'किग्रा',
  kitLb: 'पाउंड',
  kitCoach: 'कोच के सुझाव',
  kitCoachLabel: 'कोच सुझाता है',
  kitCoachTitle: '80 किग्रा × 8 दर्ज करें',
  kitCoachDetail: 'पिछली बार: 77.5 किग्रा × 8',
  kitCoachAction: '80 × 8 दर्ज करें',
  kitCoachNotNow: 'अभी नहीं',
  kitCoachAccepted: 'आपके लॉग में जुड़ गया',
  kitCoachDismissed: 'इस्तेमाल नहीं किया',
  kitFoodTitle: 'चावल, 1 कप',
  kitUnsure: 'पक्का नहीं',
  kitChips: 'चिप और बैज',
  kitChipPr: 'PR की रफ़्तार',
  kitChipFreeze: 'फ़्रीज़ बाकी',
  kitChipChest: 'छाती',
  kitBadgeBarbell: 'बारबेल एक्सरसाइज़',
  kitRows: 'पंक्तियाँ और कार्ड',
  kitRowTitle: 'बेंच प्रेस',
  kitRowSupporting: '3 सेट · पिछली बार 80 किग्रा',
  kitRowTrailing: '80 किग्रा',
  kitCardTitle: 'इस हफ़्ते की जीत',
  kitCardBody: 'चार सेशन, सब प्लान के अनुसार।',
  kitBanners: 'बैनर',
  kitBannerLogged: 'सेट 3 दर्ज हुआ',
  kitBannerLoggedBody: 'अनुमानित अधिकतम 96 किग्रा।',
  kitBannerOffline: 'आप ऑफ़लाइन हैं',
  kitBannerOfflineBody: 'सेव किया हुआ डेटा दिख रहा है। 2 मिनट पहले अपडेट हुआ।',
  kitBannerWarn: 'आज रात मेंटेनेंस',
  kitBannerWarnBody: 'लॉगिंग चलती रहेगी।',
  kitBannerError: 'सिंक नहीं हो सका',
  kitBannerErrorBody: 'आपके सेट इस फ़ोन पर सुरक्षित हैं।',
  kitTryAgain: 'फिर कोशिश करें',
  kitDismiss: 'हटाएँ',
  kitStates: 'साझा स्थितियाँ',
  kitStateLoading: 'आपका इतिहास लोड हो रहा है',
  kitStateEmpty: 'अभी कोई सेशन नहीं',
  kitStateEmptyBody: 'अपना पहला वर्कआउट दर्ज करें, वह यहाँ दिखेगा।',
  kitStateFiltered: 'कोई मेल नहीं मिला',
  kitStateFilteredBody: 'कोई दूसरा फ़िल्टर आज़माएँ।',
  kitClearFilters: 'फ़िल्टर हटाएँ',
  kitStateError: 'लोड नहीं हो सका',
  kitStateErrorBody: 'कनेक्शन जाँचें और फिर कोशिश करें।',
  kitSupportRef: 'सपोर्ट संदर्भ: FL-4F2A',
  kitStateUnauthorized: 'यह आपके लिए उपलब्ध नहीं है',
  kitStateUnauthorizedBody: 'जिम के मालिक से एक्सेस माँगें।',
  kitOverlays: 'शीट और डायलॉग',
  kitOpenSheet: 'शीट खोलें',
  kitSheetTitle: 'आज में जोड़ें',
  kitSheetBody: 'चुनें कि क्या जोड़ना है।',
  kitClose: 'बंद करें',
  kitOpenDialog: 'डायलॉग खोलें',
  kitDialogTitle: 'यह वर्कआउट हटाएँ?',
  kitDialogBody: 'आपके 3 दर्ज किए सेट हटा दिए जाएँगे।',
  kitDiscard: 'हटाएँ',
  kitKeepTraining: 'ट्रेनिंग जारी रखें',
  // Shell and navigation (DS-5). Hindi unreviewed (OW-13).
  joinGym: 'जिम से जुड़ें',
  joinGymBody:
    'अपने जिम का भेजा इनवाइट लिंक खोलें या उसका कोड डालें, तब आपका जिम कार्ड यहाँ दिखेगा।',
  checkingAccess: 'एक्सेस जाँची जा रही है',
} as const satisfies Record<CopyKey, string>;
