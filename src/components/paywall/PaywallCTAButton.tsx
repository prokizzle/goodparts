import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { packageTypeLabel } from '../paywallCopy';

interface Props {
  identifier: string;
  packageType?: string;
  priceString: string;
  purchasing: boolean;
  onPress: () => void;
}

export function PaywallCTAButton({ identifier, packageType, priceString, purchasing, onPress }: Props) {
  const typeKey = packageType ?? identifier;
  const label = packageTypeLabel(typeKey);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      disabled={purchasing}
      activeOpacity={0.7}
    >
      <View style={styles.left}>
        <Text style={styles.title}>{label}</Text>
        <Text style={styles.price}>{priceString}</Text>
      </View>
      <View style={[styles.btn, { backgroundColor: Colors.primary }]}>
        <Text style={styles.btnText}>{purchasing ? '...' : 'Buy'}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceCard,
    borderRadius: 14,
    padding: 16,
    borderWidth: 0.5,
    borderColor: Colors.hairline,
    gap: 12,
  },
  left: {
    flex: 1,
  },
  title: {
    ...Typography.headline,
    color: '#1A1A1A',
  },
  price: {
    ...Typography.body,
    color: 'rgba(30,30,30,0.6)',
    marginTop: 2,
  },
  btn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
  },
  btnText: {
    fontFamily: Typography.headline.fontFamily,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.white,
  },
});
