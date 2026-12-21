import { useState } from 'react';
import { View } from 'react-native';
import type { SocialProvider } from '@/data/identity-providers';
import { backendConfigured } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton } from '@/ui';
import { ErrorLine, OrDivider } from './AuthParts';
import { GoogleButton } from './GoogleButton';
import {
  offeredSignIns,
  providerFailureKey,
  providerOutcomeKey,
  signInWithProvider,
} from './provider-sign-in';

/**
 * The one-tap sign-ins (Google, and Apple once it has a source). One tap signs in an existing account or creates a new
 * one; the onboarding gate then asks a new member for age and notices as it does after any sign-up. While one sheet is
 * open every provider button is held, so a second tap cannot start a second sign-in. A cancelled sheet says nothing.
 * With `divider`, an "or" line follows, separating them from the email or phone form below. Draws nothing when the build
 * offers no provider.
 */
export function ProviderButtons({ divider = false }: { divider?: boolean }) {
  const { theme } = useTheme();
  const [busy, setBusy] = useState<SocialProvider | null>(null);
  const [error, setError] = useState('');
  const offered = offeredSignIns();
  if (offered.length === 0) return null;

  async function start(which: SocialProvider) {
    if (busy) return;
    setBusy(which);
    setError('');
    try {
      const outcome = await signInWithProvider(which);
      // On the web the page is leaving for Google: the button stays held so a second tap cannot start a second sign-in.
      if (outcome.status === 'redirecting') return;
      const key = providerOutcomeKey(outcome);
      if (key) setError(t(key));
      setBusy(null);
    } catch (failure) {
      setError(t(providerFailureKey(failure)));
      setBusy(null);
    }
  }
  const held = (which: SocialProvider) => busy !== null && busy !== which;
  return (
    <View style={{ gap: theme.spacing.md }}>
      {offered.includes('google') && (
        <GoogleButton
          label={t('authContinueGoogle')}
          loading={busy === 'google'}
          disabled={held('google') || !backendConfigured}
          onPress={() => void start('google')}
        />
      )}
      {offered.includes('apple') && (
        <AppButton
          label={t('authContinueApple')}
          variant="outline"
          loading={busy === 'apple'}
          disabled={held('apple') || !backendConfigured}
          onPress={() => void start('apple')}
        />
      )}
      <ErrorLine message={error} />
      {divider && <OrDivider />}
    </View>
  );
}
