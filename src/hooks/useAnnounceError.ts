import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Speaks an inline error when it appears, on iOS. InlineError is an alert plus a polite live
 * region, which Android reads; VoiceOver does not announce either on its own, so a failed tap
 * would otherwise be silent and the user would not know the card stayed (GOO-941).
 */
export function useAnnounceError(message: string | null): void {
  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
