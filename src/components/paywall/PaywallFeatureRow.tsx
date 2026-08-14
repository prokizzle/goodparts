import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface Props {
  label: string;
}

export function PaywallFeatureRow({ label }: Props) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.row}>
      <GoodPartsIcon name="check" size={14} color={colors.primary} style={styles.icon} />
      <Text style={[type.body, { color: colors.textPrimary }]}>{label}</Text>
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
    width: 20,
    textAlign: 'center',
  },
});
