import { StyleSheet, Text, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

interface Props {
  label: string;
}

export function PaywallFeatureRow({ label }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.icon, { color: colors.primary }]}>●</Text>
      <Text style={[Typography.body, { color: colors.textPrimary }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  icon: {
    fontSize: 14,
    fontFamily: Typography.title2.fontFamily,
    width: 20,
    textAlign: 'center',
  },
});
