import { StyleSheet, Text, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { Shadow } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';

interface LogoMarkProps {
  size?: number;
}

export function LogoMark({ size = 30 }: LogoMarkProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.logoMark,
        {
          backgroundColor: colors.primary,
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.28),
        },
      ]}
    >
      <Text
        style={[
          styles.logoText,
          {
            color: colors.textOnPrimary,
            fontSize: Math.round(size * 0.52),
            lineHeight: Math.round(size * 0.64),
          },
        ]}
      >
        g
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  logoMark: {
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadow.card,
  },
  logoText: {
    fontFamily: Typography.title2.fontFamily,
  },
});
