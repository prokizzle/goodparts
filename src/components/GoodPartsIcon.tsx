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
