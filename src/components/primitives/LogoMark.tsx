import { StyleSheet, Text, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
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
          shadowColor: colors.primaryDeep,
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
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
  },
  logoText: {
    fontFamily: Typography.title2.fontFamily,
  },
});
