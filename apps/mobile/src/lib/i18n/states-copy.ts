/** Copy for the shared system states (SC-7). The Hindi is unreviewed (OW-13). */
export const statesEn = {
  tryAgain: 'Try again',
  errorTitle: 'Couldn’t load this',
  errorGeneralBody: 'Something went wrong on our side. Try again in a moment.',
  errorConnectionBody: 'Check your connection and try again.',
  supportReference: 'Support reference: {reference}',
  stateOfflineTitle: 'You are offline',
  stateRefreshFailedTitle: 'Couldn’t refresh',
  stateSavedData: 'Showing saved data.',
  stateSavedDataUpdated: 'Showing saved data. Last updated {time}.',
  stateRefreshing: 'Refreshing',
  goToToday: 'Go to Today',
  sessionExpiredTitle: 'You’ve been signed out',
  sessionExpiredBody:
    'Sign in again with the same account to continue. Work saved on this device syncs after you sign in.',
} as const;

export const statesHi = {
  tryAgain: 'फिर कोशिश करें',
  errorTitle: 'यह लोड नहीं हो सका',
  errorGeneralBody: 'हमारी तरफ़ कुछ गड़बड़ हुई। थोड़ी देर में फिर कोशिश करें।',
  errorConnectionBody: 'कनेक्शन जाँचें और फिर कोशिश करें।',
  supportReference: 'सपोर्ट संदर्भ: {reference}',
  stateOfflineTitle: 'आप ऑफ़लाइन हैं',
  stateRefreshFailedTitle: 'रीफ़्रेश नहीं हो सका',
  stateSavedData: 'सेव किया हुआ डेटा दिख रहा है।',
  stateSavedDataUpdated: 'सेव किया हुआ डेटा दिख रहा है। आख़िरी अपडेट {time}।',
  stateRefreshing: 'रीफ़्रेश हो रहा है',
  goToToday: 'आज पर जाएँ',
  sessionExpiredTitle: 'आप लॉग आउट हो गए हैं',
  sessionExpiredBody:
    'जारी रखने के लिए उसी खाते से फिर लॉग इन करें। इस डिवाइस पर सेव किया काम लॉग इन के बाद सिंक होगा।',
} as const satisfies Record<keyof typeof statesEn, string>;
