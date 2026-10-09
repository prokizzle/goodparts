import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import type { tooBlendedOffer } from './tooBlended';

/**
 * The too-blended offer (GOO-979), quiet beside the part's own question. Self-Finding is pushed,
 * so back from it returns here with nothing lost: the offer shows only before anything is written.
 */
export function TooBlendedButton({ offer }: { offer: ReturnType<typeof tooBlendedOffer> }) {
  const { colors, type } = useTheme();
  const router = useRouter();
  if (!offer) return null;
  return (
    <TouchableOpacity activeOpacity={ActiveOpacity} style={styles.action} accessibilityRole="button"
      accessibilityLabel={offer.label} onPress={() => router.push(offer.route)}>
      <Text style={[type.callout, { color: colors.textSecondary }]}>{offer.label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  action: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start' },
});
