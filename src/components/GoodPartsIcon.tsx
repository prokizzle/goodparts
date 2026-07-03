import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { GLYPHS } from './iconGlyphs';
import type { GoodPartsIconName } from './iconGlyphs';

export type { GoodPartsIconName };

interface Props {
  name: GoodPartsIconName;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
}

export function GoodPartsIcon({ name, size = 18, color, style }: Props) {
  const { colors } = useTheme();
  const resolvedColor = color ?? colors.textPrimary;
  return (
    <Text
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[
        // Computed metrics are the DEFAULTS; caller `style` last so it stays an
        // escape hatch — a caller can override cosmetics like fontWeight (e.g. the
        // thin back chevron passes fontWeight:'300') or add layout. Sizing is
        // normally driven by the `size` prop, not `style`, so this doesn't clip.
        {
          color: resolvedColor,
          fontSize: size,
          fontWeight: '700',
          lineHeight: Math.ceil(size * 1.15),
          textAlign: 'center',
        },
        style,
      ]}
    >
      {GLYPHS[name]}
    </Text>
  );
}
