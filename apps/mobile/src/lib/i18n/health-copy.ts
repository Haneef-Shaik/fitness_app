/**
 * Copy for connected apps (AP-10, K-09): body weight with Health Connect and Apple Health. Spread into en.ts and hi.ts, so
 * the parity test covers every key. "Health Connect", "Apple Health" and "FitLog" are product names and are not
 * translated. The Hindi is unreviewed (OW-13).
 */
export const healthEn = {
  healthTitle: 'Connected apps',
  healthRowSub: 'Body weight with your phone’s health app',
  healthIntro:
    'Keep your body weight in step with {app}. Weight only, and only the ways you turn on. Your gym never sees it.',
  healthReadTitle: 'Read weight from {app}',
  healthReadSub: 'Weights from your scale or other apps are added to your progress',
  healthWriteTitle: 'Write weight to {app}',
  healthWriteSub: 'Weights you log in FitLog are copied to {app}',
  healthWindow: 'It looks back 30 days from the day you first turn it on.',
  healthSyncNow: 'Update now',
  healthLastSync: 'Last updated {when}',
  healthNeverSynced: 'Not updated yet',
  healthResult:
    'Added to FitLog: {imported}. Copied to {app}: {written}. Removed from {app}: {removed}.',
  healthSomeFailed: 'Weights that could not be added: {count}. Update again to retry.',
  healthOffline: 'You’re offline. Weights from {app} are added when you’re back online.',
  healthRevokedRead:
    '{app} no longer lets FitLog read weight, so reading has stopped. Your history is unchanged.',
  healthRevokedWrite:
    '{app} no longer lets FitLog write weight, so copying has stopped. Your history is unchanged.',
  healthAllowAgain: 'Allow again',
  healthRefused: '{app} did not give access. If it no longer asks, allow FitLog inside {app}.',
  healthOpenApp: 'Open {app}',
  healthStop: 'Stop sharing weight',
  healthStopped:
    'Weight sharing is off. Nothing in your history was removed, and weights already copied stay in {app}.',
  healthUnavailable: '{app} isn’t available on this device.',
  healthUpdateNeeded: '{app} needs installing or updating before FitLog can use it.',
  healthNoStore: 'This works in the FitLog app on a phone.',
  healthError: 'The update didn’t finish. Try again.',
  healthSaveFailed: 'This choice could not be saved on this phone.',
  healthAppleReadNote:
    'Apple Health does not tell apps whether reading was refused. If nothing arrives, check FitLog’s access in Apple Health.',
  healthFrom: 'From {app}',
  healthProbeWrite: 'Write a test weight',
  healthProbeClear: 'Remove test weights',
  healthProbeShow: 'Show test records',
  healthProbeList: '{count} test records: {list}',
  healthProbeFitLog: 'from FitLog',
  healthProbeTest: 'test',
};

export const healthHi: Record<keyof typeof healthEn, string> = {
  healthTitle: 'जुड़े हुए ऐप',
  healthRowSub: 'फ़ोन के हेल्थ ऐप के साथ शरीर का वज़न',
  healthIntro:
    'अपने शरीर के वज़न को {app} के साथ एक जैसा रखें। सिर्फ़ वज़न, और सिर्फ़ वही तरीके जो आप चालू करें। आपका जिम इसे कभी नहीं देखता।',
  healthReadTitle: '{app} से वज़न पढ़ें',
  healthReadSub: 'आपकी वज़न मशीन या दूसरे ऐप के वज़न आपकी प्रगति में जुड़ते हैं',
  healthWriteTitle: '{app} में वज़न लिखें',
  healthWriteSub: 'FitLog में दर्ज किए गए वज़न {app} में कॉपी होते हैं',
  healthWindow: 'यह पहली बार चालू करने के दिन से 30 दिन पीछे तक देखता है।',
  healthSyncNow: 'अभी अपडेट करें',
  healthLastSync: 'पिछली बार {when} को अपडेट हुआ',
  healthNeverSynced: 'अभी अपडेट नहीं हुआ',
  healthResult:
    'FitLog में जोड़े: {imported}। {app} में कॉपी किए: {written}। {app} से हटाए: {removed}।',
  healthSomeFailed: 'जो वज़न नहीं जुड़ सके: {count}। फिर कोशिश के लिए दोबारा अपडेट करें।',
  healthOffline: 'आप ऑफ़लाइन हैं। {app} के वज़न ऑनलाइन होने पर जुड़ेंगे।',
  healthRevokedRead:
    '{app} अब FitLog को वज़न पढ़ने नहीं देता, इसलिए पढ़ना रुक गया है। आपका इतिहास वैसा ही है।',
  healthRevokedWrite:
    '{app} अब FitLog को वज़न लिखने नहीं देता, इसलिए कॉपी करना रुक गया है। आपका इतिहास वैसा ही है।',
  healthAllowAgain: 'फिर अनुमति दें',
  healthRefused:
    '{app} ने अनुमति नहीं दी। अगर वह अब नहीं पूछता, तो {app} के अंदर FitLog को अनुमति दें।',
  healthOpenApp: '{app} खोलें',
  healthStop: 'वज़न साझा करना बंद करें',
  healthStopped:
    'वज़न साझा करना बंद है। आपके इतिहास से कुछ नहीं हटा, और कॉपी हो चुके वज़न {app} में रहेंगे।',
  healthUnavailable: 'इस डिवाइस पर {app} उपलब्ध नहीं है।',
  healthUpdateNeeded: 'FitLog के इस्तेमाल से पहले {app} को इंस्टॉल या अपडेट करना होगा।',
  healthNoStore: 'यह फ़ोन के FitLog ऐप में काम करता है।',
  healthError: 'अपडेट पूरा नहीं हुआ। फिर कोशिश करें।',
  healthSaveFailed: 'यह चुनाव इस फ़ोन पर सेव नहीं हो सका।',
  healthAppleReadNote:
    'Apple Health ऐप को यह नहीं बताता कि पढ़ने से मना किया गया है। अगर कुछ न आए, तो Apple Health में FitLog की अनुमति जाँचें।',
  healthFrom: '{app} से',
  healthProbeWrite: 'एक टेस्ट वज़न लिखें',
  healthProbeClear: 'टेस्ट वज़न हटाएँ',
  healthProbeShow: 'टेस्ट रिकॉर्ड दिखाएँ',
  healthProbeList: '{count} टेस्ट रिकॉर्ड: {list}',
  healthProbeFitLog: 'FitLog से',
  healthProbeTest: 'टेस्ट',
};
