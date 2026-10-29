import { useEffect, useRef } from 'react';
import { Linking, Modal, Pressable, ScrollView, Text, View, type TextInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_FULL_TITLE,
  HEALTH_PRIVACY_URL,
} from '../../services/cloudDisclosure';
import { addAppBreadcrumb } from '../../services/sentry';
import { focusAccessibilityLater } from '../../utils/accessibilityFocus';
import { ModalSafeArea } from '../securityNotice/ModalSafeArea';
import { displayUrl, makeCloudDisclosureStyles, sheetInsetPadding } from './cloudDisclosureStyles';

interface CloudDisclosureFullProps {
  /** 'Back' where it swaps in place of the summary; 'Close' where it is a sheet of its own. */
  closeLabel: 'Back' | 'Close';
  /** Returns to wherever the full text was opened from. Never grants or declines anything. */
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
 * The second layer of the cloud-transcription disclosure (GOO-1003): the full text, word for
 * word, with the consumer health privacy notice one tap away. Screen-reader focus moves to its
 * heading on mount, so VoiceOver and TalkBack start reading where the new content starts.
 */
export function CloudDisclosureFull({ closeLabel, onClose }: CloudDisclosureFullProps) {
  const { colors, type } = useTheme();
  const styles = makeCloudDisclosureStyles(colors);
  const headingRef = useRef<TextInstance>(null);

  useEffect(() => focusAccessibilityLater(headingRef), []);

  return (
    <View>
      <View style={styles.fullHeader}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Text style={[type.headline, styles.closeText]}>{closeLabel}</Text>
        </Pressable>
      </View>
      <Text ref={headingRef} accessibilityRole="header" style={[type.title2, styles.fullTitle]}>
        {CLOUD_DISCLOSURE_FULL_TITLE}
      </Text>
      <Text style={[type.body, styles.fullBody]}>{CLOUD_DISCLOSURE_FULL}</Text>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={displayUrl(HEALTH_PRIVACY_URL)}
        onPress={openHealthPrivacy}
        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      >
        <Text style={[type.body, styles.linkText]}>{displayUrl(HEALTH_PRIVACY_URL)}</Text>
      </Pressable>
    </View>
  );
}

interface CloudDisclosureFullSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** The full disclosure as a page sheet, for screens that are not themselves inside a Modal. */
export function CloudDisclosureFullSheet({ visible, onClose }: CloudDisclosureFullSheetProps) {
  return (
    <Modal
      testID="cloud-disclosure-sheet"
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {/* Its own window, above any security notice banner: the real insets (GOO-913). */}
      <ModalSafeArea>
        <SheetBody onClose={onClose} />
      </ModalSafeArea>
    </Modal>
  );
}

/** Mounted only inside the Modal, so the insets it reads are the ones ModalSafeArea hands it. */
function SheetBody({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const styles = makeCloudDisclosureStyles(colors);
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.sheet}
      contentContainerStyle={[styles.sheetContent, sheetInsetPadding(insets)]}
    >
      <CloudDisclosureFull closeLabel="Close" onClose={onClose} />
    </ScrollView>
  );
}
