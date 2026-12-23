// G18.app: the words the gym-link flows select on, in English and Hindi. The flows (journeys/flows/g18-*.yaml) pick a control by its visible
// text, and a Hindi run must pick the Hindi text, so the runner gives each flow its words as `-e T_NAME=text`. gym-link-copy.test.mjs pins every
// entry to apps/mobile/src/lib/i18n/gym-join-copy.ts, so a reworded screen fails there and not on the phone.

/** Flow variable -> [copy key, kind]. `gym`: the text has `{gym}`, given the gym's name. `number`: the text has `{number}`, matched by any. */
export const GYM_LINK_WORDS = Object.freeze({
  // The sign-in by phone code the journeys do first (A-11, A-12), in the language chosen on the welcome screen.
  T_GET_STARTED: ['authGetStarted', 'plain'],
  T_CREATE_TITLE: ['authCreateTitle', 'plain'],
  T_METHOD_MOBILE: ['authMethodPhone', 'plain'],
  T_METHOD_ONETIME: ['authMethodCode', 'plain'],
  T_MOBILE_LABEL: ['authPhone', 'plain'],
  T_SEND_ONETIME: ['authSendCode', 'plain'],
  T_ENTER_ONETIME: ['authCodeTitle', 'plain'],
  T_ONETIME_LABEL: ['authCodeLabel', 'plain'],
  T_VERIFY: ['authCodeVerify', 'plain'],
  // The sign-in by email and password (G18.join).
  T_HAVE_ACCOUNT: ['authHaveAccount', 'plain'],
  T_EMAIL: ['authEmail', 'plain'],
  T_PASSWORD: ['authPassword', 'plain'],
  T_LOG_IN: ['authLoginAction', 'plain'],
  T_ASK_TITLE: ['joinAskTitle', 'gym'],
  T_ASK_SEND: ['joinAskSend', 'plain'],
  T_WAIT_TITLE: ['joinWaitTitle', 'gym'],
  T_WAIT_CHECK: ['joinWaitCheck', 'plain'],
  T_HAVE_INVITE: ['joinHaveInvite', 'plain'],
  T_JOIN_TITLE: ['joinTitle', 'plain'],
  T_INVITE_LABEL: ['joinCodeLabel', 'plain'],
  T_CONTINUE: ['joinContinue', 'plain'],
  T_NOT_NOW: ['joinNotNow', 'plain'],
  T_PREVIEW_TITLE: ['joinPreviewTitle', 'gym'],
  T_CONFIRM: ['joinConfirm', 'gym'],
  T_DONE_TITLE: ['joinDoneTitle', 'gym'],
  T_OPEN_CARD: ['joinOpenCard', 'plain'],
  T_CARD_MEMBER: ['cardMemberLine', 'number'],
  T_CARD_PERMISSIONS: ['cardPermissions', 'plain'],
  T_PERM_GYM_TITLE: ['permGymTitle', 'plain'],
  T_PERM_PRIVATE_TITLE: ['permPrivateTitle', 'plain'],
  T_PERM_MESSAGES_TITLE: ['permMessagesTitle', 'plain'],
  T_REFUSED_MISMATCH: ['joinRefusedMismatchTitle', 'plain'],
  T_REFUSED_ADULT: ['joinRefusedAdultTitle', 'plain'],
});

export const GYM_LINK_COPY = Object.freeze({
  en: Object.freeze({
    authGetStarted: 'Get started',
    authCreateTitle: 'Create your account',
    authMethodPhone: 'Use phone',
    authMethodCode: 'Use a one-time code',
    authPhone: 'Phone number',
    authSendCode: 'Send me a code',
    authCodeTitle: 'Enter your code',
    authCodeLabel: 'Code',
    authCodeVerify: 'Verify',
    authHaveAccount: 'I already have an account',
    authEmail: 'Email',
    authPassword: 'Password',
    authLoginAction: 'Log in',
    joinAskTitle: 'Ask {gym} to confirm you',
    joinAskSend: 'Send request',
    joinWaitTitle: 'Waiting for {gym}',
    joinWaitCheck: 'Check again',
    joinHaveInvite: 'I have a gym invite',
    joinTitle: 'Join your gym',
    joinCodeLabel: 'Invite code',
    joinContinue: 'Continue',
    joinNotNow: 'Not now',
    joinPreviewTitle: 'Join {gym}?',
    joinConfirm: 'Join {gym}',
    joinDoneTitle: 'You are in at {gym}',
    joinOpenCard: 'Open my gym card',
    cardMemberLine: 'Member #{number}',
    cardPermissions: 'Gym permissions',
    permGymTitle: 'The gym’s records',
    permPrivateTitle: 'Your private data',
    permMessagesTitle: 'Gym messages',
    joinRefusedMismatchTitle: 'This invite is for a different number',
    joinRefusedAdultTitle: 'Joining is for adults',
  }),
  hi: Object.freeze({
    authGetStarted: 'शुरू करें',
    authCreateTitle: 'अपना खाता बनाएँ',
    authMethodPhone: 'फ़ोन से',
    authMethodCode: 'वन-टाइम कोड से',
    authPhone: 'फ़ोन नंबर',
    authSendCode: 'मुझे कोड भेजें',
    authCodeTitle: 'अपना कोड डालें',
    authCodeLabel: 'कोड',
    authCodeVerify: 'जाँचें',
    authHaveAccount: 'मेरे पास पहले से खाता है',
    authEmail: 'ईमेल',
    authPassword: 'पासवर्ड',
    authLoginAction: 'लॉग इन करें',
    joinAskTitle: '{gym} से पुष्टि करने को कहें',
    joinAskSend: 'अनुरोध भेजें',
    joinWaitTitle: '{gym} की पुष्टि का इंतज़ार',
    joinWaitCheck: 'दोबारा देखें',
    joinHaveInvite: 'मेरे पास जिम का इनवाइट है',
    joinTitle: 'अपने जिम से जुड़ें',
    joinCodeLabel: 'इनवाइट कोड',
    joinContinue: 'आगे बढ़ें',
    joinNotNow: 'अभी नहीं',
    joinPreviewTitle: '{gym} से जुड़ें?',
    joinConfirm: '{gym} से जुड़ें',
    joinDoneTitle: '{gym} में आपका स्वागत है',
    joinOpenCard: 'मेरा जिम कार्ड खोलें',
    cardMemberLine: 'सदस्य #{number}',
    cardPermissions: 'जिम अनुमतियाँ',
    permGymTitle: 'जिम के रिकॉर्ड',
    permPrivateTitle: 'आपका निजी डेटा',
    permMessagesTitle: 'जिम के संदेश',
    joinRefusedMismatchTitle: 'यह इनवाइट किसी दूसरे नंबर के लिए है',
    joinRefusedAdultTitle: 'जुड़ना केवल वयस्कों के लिए है',
  }),
});

/** Maestro matches a text as a regular expression, so every character that means something there is escaped. */
export const escapeForMaestro = (text) => text.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&');

/** The flow variables for one language and one gym name: `{ T_HAVE_INVITE: ..., T_CONFIRM: ..., ... }`. */
export function gymLinkWords(locale, gymName) {
  const copy = GYM_LINK_COPY[locale];
  if (!copy) throw new Error(`no gym-link words for the language ${locale}`);
  return Object.fromEntries(
    Object.entries(GYM_LINK_WORDS).map(([name, [key, kind]]) => [
      name,
      kind === 'number'
        ? `${escapeForMaestro(copy[key].replace('{number}', ''))}.*`
        : escapeForMaestro(kind === 'gym' ? copy[key].replace('{gym}', gymName) : copy[key]),
    ]),
  );
}
