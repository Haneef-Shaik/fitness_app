/**
 * Copy for FitLog Pro (G15.app: P-01 paywall, P-02 trial, P-03 manage, P-04 locked). Spread into en.ts and hi.ts, so the
 * parity test covers every key. No price or product name is written here: those come from the store. The Hindi is
 * unreviewed (OW-13).
 */
export const proEn = {
  proTitle: 'FitLog Pro',
  proSettingsSub: 'AI food suggestions and your plan',
  proSee: 'See FitLog Pro',
  proHeadline: 'Log a meal by saying it or snapping it',
  proBenefitDescribe: 'Describe a meal in words, up to {count} a day',
  proBenefitPhoto: 'Photograph a meal, up to {count} a day',
  proBenefitCheck: 'You check every suggestion before it counts',
  proFreeNote: 'Search, barcodes, quick add, recipes and all your training stay free.',
  proNotNow: 'Not now',
  proLegal: 'Terms and privacy',

  proUnavailableTitle: 'Purchases are not available',
  proUnavailableBody:
    'No store is set up for this app yet, so nothing can be bought or restored here.',
  proProductsFailed: 'The store’s prices could not be loaded.',
  proLoading: 'Checking your plan',
  proStatusOffline: 'Connect to the internet to see your plan.',
  proStatusFailed: 'Your plan could not be checked.',
  proRetry: 'Try again',

  proPrice: '{price} {period}',
  proPerDay: 'a day',
  proPerWeek: 'a week',
  proPerMonth: 'a month',
  proPerYear: 'a year',
  proEveryDays: 'every {count} days',
  proEveryWeeks: 'every {count} weeks',
  proEveryMonths: 'every {count} months',
  proEveryYears: 'every {count} years',
  proTrialDay: '{count} day free trial',
  proTrialDays: '{count} days free trial',
  proTrialWeek: '{count} week free trial',
  proTrialWeeks: '{count} weeks free trial',
  proTrialMonth: '{count} month free trial',
  proTrialMonths: '{count} months free trial',
  proTrialYear: '{count} year free trial',
  proTrialYears: '{count} years free trial',
  proSubscribe: 'Subscribe',
  proStartTrial: 'Start free trial',
  proRenewal: 'Renews automatically until you cancel it in your store account.',
  proTrialSheetBody:
    'Pro starts today. When the trial ends, {price} is charged {period} until you cancel. To pay nothing, cancel in your store account before the trial ends.',
  proClose: 'Close',

  proRestore: 'Restore purchase',
  proRestored: 'Your purchase is restored.',
  proRestoreNothing: 'No active subscription was found for this store account.',
  proRestoreFailed: 'The store could not be asked. Try again.',
  proBuyFailed: 'The purchase did not finish.',

  proVerifyingTitle: 'Checking your purchase',
  proVerifyingBody:
    'We are confirming it with the store. You will not be asked to pay again. This can take a moment.',
  proPendingTitle: 'Payment pending',
  proPendingBody:
    'The store has not completed the payment. Pro starts when it does. Nothing else is needed from you.',
  proCheckAgain: 'Check again',
  proConflictTitle: 'This purchase is on another account',
  proConflictBody:
    'A store subscription can belong to one FitLog account. Sign in to that account, or contact support.',
  proRefusedTitle: 'This account cannot take a purchase',
  proRefusedBody: 'Contact support about this account before paying again.',
  proOpenSettings: 'Open settings',

  proActive: 'Pro is on',
  proTrialActive: 'Free trial is on',
  proGrace: 'Pro is on while a payment is retried',
  proRenewsOn: 'Renews on {date}',
  proEndsOn: 'Ends on {date}',
  proGraceUntil: 'Update your payment method. Pro stays on until {date}.',
  proGranted: 'Given by FitLog support. There is no store subscription.',
  proUsageTitle: 'Today’s AI suggestions',
  proUsageText: 'Described meals: {used} of {limit}',
  proUsagePhoto: 'Meal photos: {used} of {limit}',
  proUsageReset: 'Counts reset at midnight UTC.',
  proManage: 'Manage subscription',
  proManageFailed: 'The store page could not be opened.',

  proExpiredTitle: 'Your Pro has ended',
  proRevokedTitle: 'Pro was removed from this account',
  proEndedBody:
    'Your meals, photos and earlier suggestions are kept, and ready suggestions can still be confirmed.',
} as const;

export const proHi = {
  proTitle: 'FitLog Pro',
  proSettingsSub: 'AI भोजन सुझाव और आपका प्लान',
  proSee: 'FitLog Pro देखें',
  proHeadline: 'भोजन बोलकर लिखें या फ़ोटो से जोड़ें',
  proBenefitDescribe: 'शब्दों में भोजन बताएँ, दिन में {count} तक',
  proBenefitPhoto: 'भोजन की फ़ोटो लें, दिन में {count} तक',
  proBenefitCheck: 'हर सुझाव गिनने से पहले आप जाँचते हैं',
  proFreeNote: 'खोज, बारकोड, झटपट जोड़ना, रेसिपी और आपकी पूरी ट्रेनिंग मुफ़्त रहते हैं।',
  proNotNow: 'अभी नहीं',
  proLegal: 'नियम और गोपनीयता',

  proUnavailableTitle: 'ख़रीद उपलब्ध नहीं है',
  proUnavailableBody:
    'इस ऐप के लिए अभी कोई स्टोर सेट नहीं है, इसलिए यहाँ कुछ ख़रीदा या बहाल नहीं किया जा सकता।',
  proProductsFailed: 'स्टोर की कीमतें लोड नहीं हो सकीं।',
  proLoading: 'आपका प्लान जाँचा जा रहा है',
  proStatusOffline: 'अपना प्लान देखने के लिए इंटरनेट से जुड़ें।',
  proStatusFailed: 'आपका प्लान जाँचा नहीं जा सका।',
  proRetry: 'फिर कोशिश करें',

  proPrice: '{price} {period}',
  proPerDay: 'प्रति दिन',
  proPerWeek: 'प्रति सप्ताह',
  proPerMonth: 'प्रति माह',
  proPerYear: 'प्रति वर्ष',
  proEveryDays: 'हर {count} दिन',
  proEveryWeeks: 'हर {count} सप्ताह',
  proEveryMonths: 'हर {count} महीने',
  proEveryYears: 'हर {count} साल',
  proTrialDay: '{count} दिन का मुफ़्त ट्रायल',
  proTrialDays: '{count} दिन का मुफ़्त ट्रायल',
  proTrialWeek: '{count} सप्ताह का मुफ़्त ट्रायल',
  proTrialWeeks: '{count} सप्ताह का मुफ़्त ट्रायल',
  proTrialMonth: '{count} महीने का मुफ़्त ट्रायल',
  proTrialMonths: '{count} महीने का मुफ़्त ट्रायल',
  proTrialYear: '{count} साल का मुफ़्त ट्रायल',
  proTrialYears: '{count} साल का मुफ़्त ट्रायल',
  proSubscribe: 'सदस्यता लें',
  proStartTrial: 'मुफ़्त ट्रायल शुरू करें',
  proRenewal: 'स्टोर खाते में रद्द करने तक यह अपने आप नवीनीकृत होता है।',
  proTrialSheetBody:
    'Pro आज से शुरू होगा। ट्रायल खत्म होने पर, रद्द करने तक {price} {period} लिया जाएगा। कुछ न देने के लिए ट्रायल खत्म होने से पहले अपने स्टोर खाते में रद्द करें।',
  proClose: 'बंद करें',

  proRestore: 'ख़रीद बहाल करें',
  proRestored: 'आपकी ख़रीद बहाल हो गई।',
  proRestoreNothing: 'इस स्टोर खाते पर कोई चालू सदस्यता नहीं मिली।',
  proRestoreFailed: 'स्टोर से पूछा नहीं जा सका। फिर कोशिश करें।',
  proBuyFailed: 'ख़रीद पूरी नहीं हुई।',

  proVerifyingTitle: 'आपकी ख़रीद जाँची जा रही है',
  proVerifyingBody:
    'हम स्टोर से इसकी पुष्टि कर रहे हैं। आपसे दोबारा पैसे नहीं लिए जाएँगे। इसमें थोड़ा समय लग सकता है।',
  proPendingTitle: 'भुगतान बाकी है',
  proPendingBody:
    'स्टोर ने भुगतान पूरा नहीं किया है। पूरा होते ही Pro शुरू होगा। आपको और कुछ नहीं करना है।',
  proCheckAgain: 'फिर जाँचें',
  proConflictTitle: 'यह ख़रीद दूसरे खाते पर है',
  proConflictBody:
    'एक स्टोर सदस्यता एक ही FitLog खाते की हो सकती है। उस खाते से साइन इन करें, या सहायता से संपर्क करें।',
  proRefusedTitle: 'यह खाता ख़रीद नहीं ले सकता',
  proRefusedBody: 'दोबारा पैसे देने से पहले इस खाते के बारे में सहायता से संपर्क करें।',
  proOpenSettings: 'सेटिंग खोलें',

  proActive: 'Pro चालू है',
  proTrialActive: 'मुफ़्त ट्रायल चालू है',
  proGrace: 'भुगतान दोबारा आज़माए जाने तक Pro चालू है',
  proRenewsOn: '{date} को नवीनीकरण',
  proEndsOn: '{date} को समाप्त',
  proGraceUntil: 'अपना भुगतान तरीका अपडेट करें। Pro {date} तक चालू रहेगा।',
  proGranted: 'FitLog सहायता ने दिया है। कोई स्टोर सदस्यता नहीं है।',
  proUsageTitle: 'आज के AI सुझाव',
  proUsageText: 'बताए गए भोजन: {limit} में से {used}',
  proUsagePhoto: 'भोजन की फ़ोटो: {limit} में से {used}',
  proUsageReset: 'गिनती UTC आधी रात को फिर शुरू होती है।',
  proManage: 'सदस्यता प्रबंधित करें',
  proManageFailed: 'स्टोर पेज नहीं खुल सका।',

  proExpiredTitle: 'आपका Pro समाप्त हो गया है',
  proRevokedTitle: 'इस खाते से Pro हटा दिया गया',
  proEndedBody:
    'आपके भोजन, फ़ोटो और पुराने सुझाव सुरक्षित हैं, और तैयार सुझाव अब भी पुष्टि किए जा सकते हैं।',
} as const satisfies Record<keyof typeof proEn, string>;
