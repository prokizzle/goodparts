import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';

interface Props {
  label: string;
}

export function PaywallFeatureRow({ label }: Props) {
  return (
    <View style={styles.row}>
      <Text style={styles.icon}>●</Text>
      <Text style={[Typography.body, { color: '#1A1A1A' }]}>{label}</Text>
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
    color: Colors.primary,
    fontFamily: Typography.title2.fontFamily,
    width: 20,
    textAlign: 'center',
  },
});
