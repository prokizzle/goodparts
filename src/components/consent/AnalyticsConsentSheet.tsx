import { useEffect, useRef } from 'react';
import { Modal, ScrollView, Text, type TextInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { focusAccessibilityLater } from '../../utils/accessibilityFocus';
import { ModalSafeArea } from '../securityNotice/ModalSafeArea';
import { AnalyticsConsentChoice } from './AnalyticsConsentChoice';
import { makeCloudDisclosureStyles, sheetInsetPadding } from './cloudDisclosureStyles';

export const ANALYTICS_SHEET_TITLE = 'Share usage analytics?';

interface AnalyticsConsentSheetProps {
  visible: boolean;
  busy?: boolean;
  onAllow: () => void;
  /** Not now, and every dismissal (Android back, the iOS page-sheet swipe): never a grant. */
  onNotNow: () => void;
}

/**
 * The analytics consent as a page sheet (GOO-969): the Privacy & data toggle's way to turn
 * analytics on, and the one ask after a claim or a new disclosure version (GOO-1102). Onboarding
 * asks on its own card instead (OnboardingAnalyticsConsent).
 */
export function AnalyticsConsentSheet({ visible, busy = false, onAllow, onNotNow }: AnalyticsConsentSheetProps) {
  return (
    <Modal
      testID="analytics-consent-sheet"
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onNotNow}
    >
      <ModalSafeArea>
        <SheetBody busy={busy} onAllow={onAllow} onNotNow={onNotNow} />
      </ModalSafeArea>
    </Modal>
  );
}

/** Mounted only inside the Modal, so the insets it reads are the ones ModalSafeArea hands it. */
function SheetBody({ busy, onAllow, onNotNow }: Omit<AnalyticsConsentSheetProps, 'visible'>) {
  const { colors, type } = useTheme();
  const styles = makeCloudDisclosureStyles(colors);
  const insets = useSafeAreaInsets();
  const headingRef = useRef<TextInstance>(null);

  // Screen readers start where the new content starts.
  useEffect(() => focusAccessibilityLater(headingRef), []);

  return (
    <ScrollView style={styles.sheet} contentContainerStyle={[styles.sheetContent, sheetInsetPadding(insets)]}>
      <Text ref={headingRef} accessibilityRole="header" style={[type.title2, styles.fullTitle]}>
        {ANALYTICS_SHEET_TITLE}
      </Text>
      <AnalyticsConsentChoice busy={busy} onAllow={onAllow} onNotNow={onNotNow} />
    </ScrollView>
  );
}
