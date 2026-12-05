import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Speaks `message` once when it appears (and again if it changes), for what must interrupt a screen reader.
 * Android's live region does that on its own, and the `alert` role announces nothing on iOS, so on iOS
 * VoiceOver is told directly. Pass null to stay quiet.
 */
export function useAnnouncement(message: string | null) {
  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
