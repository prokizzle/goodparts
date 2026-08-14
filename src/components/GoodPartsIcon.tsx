import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { IONICON_NAMES } from './iconGlyphs';
import type { GoodPartsIconName } from './iconGlyphs';

export type { GoodPartsIconName };

interface Props {
  name: GoodPartsIconName;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
}

/** GOO-447: one icon language. Renders from the bundled Ionicons font — the
 *  old implementation drew raw Unicode dingbats as platform text, so glyphs
 *  changed shape per OS. The name set stays ours (IONICON_NAMES maps it), so
 *  call sites never learn the vendor's vocabulary. */
export function GoodPartsIcon({ name, size = 18, color, style }: Props) {
  const { colors } = useTheme();
  // Font-affecting caller styles are DROPPED, not merged: the glyph renders
  // from the Ionicons font, and a stray fontWeight/fontFamily (legal on the
  // old Text-dingbat implementation) makes Android fall back to a system
  // font and draw empty boxes. Sizing is the `size` prop's job. Layout props
  // (margins, transforms) pass through untouched.
  const { fontFamily: _ff, fontWeight: _fw, fontSize: _fs, lineHeight: _lh, ...layout } =
    StyleSheet.flatten(style) ?? {};
  return (
    <Ionicons
      accessibilityElementsHidden
      importantForAccessibility="no"
      name={IONICON_NAMES[name] as keyof typeof Ionicons.glyphMap}
      size={size}
      color={color ?? colors.textPrimary}
      style={layout}
    />
  );
}
