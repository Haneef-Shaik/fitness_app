/** Copy for messages FitLog's operator sends to a member, and for allowing them (PL-6). The Hindi is unreviewed (OW-15). */
export const pushEn = {
  pushChannel: 'Messages from FitLog',
  pushOfferTitle: 'Get messages from FitLog?',
  pushOfferBody: 'We’ll let you know when there is something for you. Next, your phone will ask.',
  pushOfferYes: 'Turn on',
  notificationMessage: 'Message from FitLog',
  notificationMessageBody: 'This message can’t be shown.',
} as const;

export const pushHi = {
  pushChannel: 'FitLog के संदेश',
  pushOfferTitle: 'FitLog के संदेश पाएँ?',
  pushOfferBody: 'आपके लिए कुछ होगा तो हम बताएँगे। इसके बाद आपका फ़ोन अनुमति माँगेगा।',
  pushOfferYes: 'चालू करें',
  notificationMessage: 'FitLog का संदेश',
  notificationMessageBody: 'यह संदेश दिखाया नहीं जा सकता।',
} as const;
