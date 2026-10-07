import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { DEPTH_CONSENT_COPY, DEPTH_CONSENT_SHEET_COPY } from '../../data/depthConsent';
import { makeSheetStyles } from './DepthConsentSheet.styles';

interface DepthConsentSheetProps {
  visible: boolean;
  /** False when there is nothing to grant (already granted, or not yet read): only the dismiss shows. */
  canGrant: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}

/**
 * The go-deeper explanation (GOO-978). Every grant passes through it and takes effect only on its
 * confirm; the (i) beside the checkbox opens it too. Presentational: the row owns the write.
 * The title, body and stance note are the GOO-711 reviewed copy, unchanged.
 */
export function DepthConsentSheet({ visible, canGrant, onConfirm, onDismiss }: DepthConsentSheetProps) {
  const { colors, type } = useTheme();
  const styles = makeSheetStyles(colors);

  return (
    <Modal
      testID="depth-consent-sheet"
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <View style={styles.backdrop}>
        <ScrollView style={styles.card} contentContainerStyle={styles.cardContent}>
          <Text accessibilityRole="header" style={[type.title2, styles.title]}>
            {DEPTH_CONSENT_COPY.title}
          </Text>
          <Text style={[type.body, styles.body]}>{DEPTH_CONSENT_COPY.grantedSubtitle}</Text>
          <Text style={[type.caption, styles.stance]}>{DEPTH_CONSENT_COPY.stanceNote}</Text>
          {canGrant ? (
            <TouchableOpacity
              activeOpacity={ActiveOpacity}
              accessibilityRole="button"
              accessibilityLabel={DEPTH_CONSENT_COPY.grantAction}
              style={styles.primaryBtn}
              onPress={onConfirm}
            >
              <Text style={styles.primaryText}>{DEPTH_CONSENT_COPY.grantAction}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            activeOpacity={ActiveOpacity}
            accessibilityRole="button"
            accessibilityLabel={DEPTH_CONSENT_SHEET_COPY.declineAction}
            style={styles.secondaryBtn}
            onPress={onDismiss}
          >
            <Text style={styles.secondaryText}>{DEPTH_CONSENT_SHEET_COPY.declineAction}</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}
