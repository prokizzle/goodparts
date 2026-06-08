import { Text, type StyleProp, type TextStyle } from 'react-native';
import { Colors } from '../design-tokens/colors';
import { GLYPHS } from './iconGlyphs';
import type { GoodPartsIconName } from './iconGlyphs';

export type { GoodPartsIconName };

interface Props {
  name: GoodPartsIconName;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
}

export function GoodPartsIcon({ name, size = 18, color = Colors.textPrimary, style }: Props) {
  return (
    <Text
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[
        {
          color,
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
