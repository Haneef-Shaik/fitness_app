import * as Linking from 'expo-linking';
import { AUTH_CALLBACK_PATH } from '@/lib/auth-callback';
import type { CodeTarget } from './auth-requests';
import type { CodeNotice } from './CodeEntry';
import type { Method } from './MethodChoice';

/** What the email screens share: the typed address (kept across screens) and the way back. */
export interface EmailProps {
  email: string;
  onEmail: (email: string) => void;
  onBack: () => void;
}

/** What the sign-up and log-in screens share beyond the email: the method, the phone, and where a code goes. */
export interface ChoiceProps {
  method: Method;
  onMethod: (method: Method) => void;
  phone: string;
  onPhone: (phone: string) => void;
  onCode: (target: CodeTarget, notice?: CodeNotice) => void;
}

export const emailAndPassword = (method: Method) =>
  method.identity === 'email' && method.credential === 'password';

/** Where an email link (verify, reset) opens the app. */
export const authRedirectTo = () => Linking.createURL(AUTH_CALLBACK_PATH);
