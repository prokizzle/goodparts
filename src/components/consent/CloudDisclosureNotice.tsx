import { useEffect, useRef } from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle, type ViewInstance } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import {
  CLOUD_DISCLOSURE_LINK_LABEL,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TITLE,
} from '../../services/cloudDisclosure';
import { focusAccessibilityLater } from '../../utils/accessibilityFocus';
import { makeCloudDisclosureStyles } from './cloudDisclosureStyles';

interface CloudDisclosureNoticeProps {
  /** Shows the full disclosure. Never grants or declines anything. */
  onOpenFull: () => void;
  /**
   * Bump this after the full text closes: each new value above 0 (on mount as well) moves
   * screen-reader focus to the link, so it does not stay on a control that has just gone.
   */
  focusLinkSignal?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * The first layer of the cloud-transcription disclosure (GOO-1003): its title and summary, and a
 * link to the full text. The ledger hash covers exactly these strings plus the full text, so this
 * is the only component allowed to render the title and summary on any grant surface.
 */
export function CloudDisclosureNotice({ onOpenFull, focusLinkSignal = 0, style }: CloudDisclosureNoticeProps) {
  const { colors, type } = useTheme();
  const styles = makeCloudDisclosureStyles(colors);
  const linkRef = useRef<ViewInstance>(null);
  useEffect(() => (focusLinkSignal > 0 ? focusAccessibilityLater(linkRef) : undefined), [focusLinkSignal]);
  return (
    <View style={style}>
      <Text accessibilityRole="header" style={[type.title2, styles.title]}>
        {CLOUD_DISCLOSURE_TITLE}
      </Text>
      <Text style={[type.body, styles.summary]}>{CLOUD_DISCLOSURE_SUMMARY}</Text>
      <Pressable
        ref={linkRef}
        accessibilityRole="link"
        accessibilityLabel={CLOUD_DISCLOSURE_LINK_LABEL}
        accessibilityHint="Shows the full cloud transcription disclosure"
        onPress={onOpenFull}
        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      >
        <Text style={[type.body, styles.linkText]}>{CLOUD_DISCLOSURE_LINK_LABEL}</Text>
      </Pressable>
    </View>
  );
}
