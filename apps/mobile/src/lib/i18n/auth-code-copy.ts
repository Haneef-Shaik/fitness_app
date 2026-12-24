/** Copy for sign-in by a one-time code sent to an email address (G13.test, D24): the method choice and A-12 code. The Hindi is unreviewed (OW-13). */
export const authCodeEn = {
  authMethodCredentialTitle: 'Password or code?',
  authMethodPassword: 'Use a password',
  authMethodCode: 'Use a code',
  authCodeCreateTitle: 'Create your account',
  authCodeCreateSub: 'We will send you a code. No password to remember.',
  authCodeLoginTitle: 'Welcome back',
  authCodeLoginSub: 'We will send you a code to log in.',
  authSendCode: 'Send me a code',
  authCodeTitle: 'Enter your code',
  authCodeBodyEmail:
    'We emailed a code to {target}. Open the email and type the code here. It works for 5 minutes.',
  authCodeLabel: 'Code',
  authCodeVerify: 'Verify',
  authCodeResend: 'Send a new code',
  authCodeResent: 'A new code is on its way. The earlier one no longer works.',
  authCodeTriesLeft: '{count} tries left',
  authErrCodeFormat: 'Enter all the digits of the code from the email.',
  authErrCodeWrong: 'That code is wrong or has expired. Check it, or send a new code.',
  authErrCodeExpired: 'This code has expired. Send a new one.',
  authErrCodeLocked: 'Too many wrong codes. Send a new code to try again.',
  authPasswordNotKeptTitle: 'Your password was not kept',
  authPasswordNotKeptBody:
    'If you chose a password when you signed up, it was not kept because your email was confirmed later. You can set one in Settings, under Account and security, or keep signing in with an emailed code.',
} as const;

export const authCodeHi = {
  authMethodCredentialTitle: 'पासवर्ड या कोड?',
  authMethodPassword: 'पासवर्ड से',
  authMethodCode: 'वन-टाइम कोड से',
  authCodeCreateTitle: 'अपना खाता बनाएँ',
  authCodeCreateSub: 'हम आपको एक कोड भेजेंगे। कोई पासवर्ड याद रखने की ज़रूरत नहीं।',
  authCodeLoginTitle: 'वापसी पर स्वागत है',
  authCodeLoginSub: 'लॉग इन करने के लिए हम आपको एक कोड भेजेंगे।',
  authSendCode: 'मुझे कोड भेजें',
  authCodeTitle: 'अपना कोड डालें',
  authCodeBodyEmail:
    'हमने {target} पर एक कोड ईमेल किया है। ईमेल खोलकर कोड यहाँ लिखें। यह 5 मिनट तक चलेगा।',
  authCodeLabel: 'कोड',
  authCodeVerify: 'जाँचें',
  authCodeResend: 'नया कोड भेजें',
  authCodeResent: 'नया कोड आ रहा है। पुराना कोड अब नहीं चलेगा।',
  authCodeTriesLeft: '{count} कोशिशें बाकी',
  authErrCodeFormat: 'ईमेल में आए कोड के सभी अंक लिखें।',
  authErrCodeWrong: 'वह कोड ग़लत है या पुराना हो गया है। जाँचें, या नया कोड भेजें।',
  authErrCodeExpired: 'इस कोड का समय पूरा हो गया। नया कोड भेजें।',
  authErrCodeLocked: 'बहुत ग़लत कोड डाले गए। दोबारा कोशिश के लिए नया कोड भेजें।',
  authPasswordNotKeptTitle: 'आपका पासवर्ड नहीं रखा गया',
  authPasswordNotKeptBody:
    'अगर आपने साइन अप करते समय पासवर्ड चुना था, तो वह नहीं रखा गया, क्योंकि आपके ईमेल की पुष्टि बाद में हुई। आप सेटिंग्स में खाता और सुरक्षा में नया पासवर्ड बना सकते हैं, या ईमेल कोड से साइन इन करते रहें।',
} as const satisfies Record<keyof typeof authCodeEn, string>;
