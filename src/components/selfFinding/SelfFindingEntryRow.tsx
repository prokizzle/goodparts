import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { USE_SUPABASE } from '../../supabase/config';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { SELF_FINDING_COPY } from './selfFindingCopy';

/**
 * The self-finding practice's entry on home (GOO-706), under "Or just speak freely": a quiet
 * secondary row in SpeakFreelyRow's shape, so it reads as an option rather than one more prompt.
 * Never disabled during a take: the practice is written and never touches the microphone.
 * Hidden on the Firebase fallback, which has no Visit RPCs.
 */
export function SelfFindingEntryRow() {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = makeStyles(colors);
  if (!USE_SUPABASE) return null;
  return (
    <Pressable
      onPress={() => router.push('/self-finding')}
      accessibilityRole="button"
      accessibilityHint={SELF_FINDING_COPY.entryHint}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <GoodPartsIcon name="feather" size={16} color={colors.textSecondary} />
      <Text style={styles.label}>{SELF_FINDING_COPY.entryAction}</Text>
    </Pressable>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // SpeakFreelyRow's slot without its dashed border: it sits right under that row, and a second
    // dashed box would read as a second way to record.
    row: {
      minHeight: HitTarget,
      marginHorizontal: Spacing.xl,
      marginTop: Spacing.xs,
      paddingHorizontal: Spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      borderRadius: Radius.lg,
    },
    // A fill change, the surfaces' press language (GOO-440).
    rowPressed: { backgroundColor: colors.surfacePressed },
    // SpeakFreelyRow's label. A bare fontWeight falls back to the system font; pair it with the
    // loaded bold face (GOO-502).
    label: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  });
