import { useEffect, useRef } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View, type TextInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_FULL_TITLE,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TITLE,
  HEALTH_PRIVACY_URL,
} from '../../services/cloudDisclosure';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../services/analyticsDisclosure';
import { addAppBreadcrumb } from '../../services/sentry';
import { focusAccessibilityLater } from '../../utils/accessibilityFocus';
import { ModalSafeArea } from '../securityNotice/ModalSafeArea';
import { displayUrl, makeCloudDisclosureStyles, sheetInsetPadding } from './cloudDisclosureStyles';
import { CONSENT_ROW_LABEL, type ConsentKind } from './consentToggleCopy';

interface ConsentFullTextSheetProps {
  kind: ConsentKind;
  visible: boolean;
  /** Every dismissal: Close, Android back, the iOS page-sheet swipe. Never grants or declines. */
  onClose: () => void;
}

function openHealthPrivacy() {
  Linking.openURL(HEALTH_PRIVACY_URL).catch((e: unknown) => {
    addAppBreadcrumb(
      'consent',
      'could not open health privacy notice',
      { error: e instanceof Error ? e.message : String(e) },
      'warning',
    );
  });
}

/**
 * A disclosure's COMPLETE signed text as a page sheet (GOO-918): what "Learn more" on a consent
 * toggle opens. For collection that is the title, the summary and the full text, all three strings
 * sha256(CLOUD_DISCLOSURE_TEXT) covers, so a grant given from a toggle attests text the person could
 * read in full. For analytics it is ANALYTICS_DISCLOSURE_TEXT whole. The full-text subheading and
 * the analytics heading are chrome.
 */
export function ConsentFullTextSheet({ kind, visible, onClose }: ConsentFullTextSheetProps) {
  return (
    <Modal
      testID="consent-full-text-sheet"
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <ModalSafeArea>
        <SheetBody kind={kind} onClose={onClose} />
      </ModalSafeArea>
    </Modal>
  );
}

/** Mounted only inside the Modal, so the insets it reads are the ones ModalSafeArea hands it. */
function SheetBody({ kind, onClose }: Omit<ConsentFullTextSheetProps, 'visible'>) {
  const { colors, type } = useTheme();
  const styles = makeCloudDisclosureStyles(colors);
  const insets = useSafeAreaInsets();
  const headingRef = useRef<TextInstance>(null);

  // Screen readers start where the new content starts.
  useEffect(() => focusAccessibilityLater(headingRef), []);

  return (
    <ScrollView style={styles.sheet} contentContainerStyle={[styles.sheetContent, sheetInsetPadding(insets)]}>
      <View style={styles.fullHeader}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Text style={[type.headline, styles.closeText]}>Close</Text>
        </Pressable>
      </View>
      {kind === 'collection' ? (
        <>
          <Text ref={headingRef} accessibilityRole="header" style={[type.title2, styles.fullTitle]}>
            {CLOUD_DISCLOSURE_TITLE}
          </Text>
          <Text selectable style={[type.body, styles.summary]}>{CLOUD_DISCLOSURE_SUMMARY}</Text>
          <Text accessibilityRole="header" style={[type.headline, styles.fullTitle, local.sectionGap]}>
            {CLOUD_DISCLOSURE_FULL_TITLE}
          </Text>
          <Text selectable style={[type.body, styles.fullBody]}>{CLOUD_DISCLOSURE_FULL}</Text>
        </>
      ) : (
        <>
          <Text ref={headingRef} accessibilityRole="header" style={[type.title2, styles.fullTitle]}>
            {CONSENT_ROW_LABEL.analytics}
          </Text>
          <Text selectable style={[type.body, styles.fullBody]}>{ANALYTICS_DISCLOSURE_TEXT}</Text>
        </>
      )}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={displayUrl(HEALTH_PRIVACY_URL)}
        onPress={openHealthPrivacy}
        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      >
        <Text style={[type.body, styles.linkText]}>{displayUrl(HEALTH_PRIVACY_URL)}</Text>
      </Pressable>
    </ScrollView>
  );
}

const local = StyleSheet.create({
  sectionGap: { marginTop: Spacing.xl },
});
