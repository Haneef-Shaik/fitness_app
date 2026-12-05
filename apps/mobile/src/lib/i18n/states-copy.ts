/** Copy for the shared system states (SC-7). The Hindi is unreviewed (OW-13). */
export const statesEn = {
  tryAgain: 'Try again',
  errorTitle: 'Couldn’t load this',
  errorGeneralBody: 'Something went wrong on our side. Try again in a moment.',
  errorConnectionBody: 'Check your connection and try again.',
  supportReference: 'Support reference: {reference}',
} as const;

export const statesHi = {
  tryAgain: 'फिर कोशिश करें',
  errorTitle: 'यह लोड नहीं हो सका',
  errorGeneralBody: 'हमारी तरफ़ कुछ गड़बड़ हुई। थोड़ी देर में फिर कोशिश करें।',
  errorConnectionBody: 'कनेक्शन जाँचें और फिर कोशिश करें।',
  supportReference: 'सपोर्ट संदर्भ: {reference}',
} as const satisfies Record<keyof typeof statesEn, string>;
