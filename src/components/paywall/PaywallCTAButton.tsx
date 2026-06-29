import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { packageTypeLabel, ctaLabel } from '../paywallCopy';

interface Props {
  identifier: string;
  packageType?: string;
  priceString: string;
  purchasing: boolean;
  onPress: () => void;
}

export function PaywallCTAButton({ identifier, packageType, priceString, purchasing, onPress }: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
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
      <View style={[styles.btn, { backgroundColor: colors.primary }]}>
        <Text style={styles.btnText}>{purchasing ? '...' : ctaLabel(typeKey)}</Text>
      </View>
    </TouchableOpacity>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceCard,
      borderRadius: 14,
      padding: 16,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      gap: 12,
    },
    left: {
      flex: 1,
    },
    title: {
      ...Typography.headline,
      color: colors.textPrimary,
    },
    price: {
      ...Typography.body,
      color: colors.textSecondary,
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
      color: colors.white,
    },
  });
