import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';

interface LogoMarkProps {
  size?: number;
}

export function LogoMark({ size = 30 }: LogoMarkProps) {
  return (
    <View
      style={[
        styles.logoMark,
        { width: size, height: size, borderRadius: Math.round(size * 0.28) },
      ]}
    >
      <Text
        style={[
          styles.logoText,
          {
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
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.primaryDeep,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
  },
  logoText: {
    fontFamily: Typography.title2.fontFamily,
    color: Colors.textOnPrimary,
  },
});
