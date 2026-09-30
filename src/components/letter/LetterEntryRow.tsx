import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { USE_SUPABASE } from '../../supabase/config';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { LETTER_COPY } from './letterCopy';

/**
 * The unsent letter's entry on home (GOO-787), under the self-finding practice's: the same quiet
 * secondary row, so it reads as an option rather than one more prompt. Not disabled during a take:
 * a letter can be typed, and its own Record waits for the take in flight. Hidden on the Firebase
 * fallback, which has no letter door and would save a letter as a plain take.
 */
export function LetterEntryRow() {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = makeStyles(colors);
  if (!USE_SUPABASE) return null;
  return (
    <Pressable
      onPress={() => router.push('/letter')}
      accessibilityRole="button"
      accessibilityHint={LETTER_COPY.entryHint}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <GoodPartsIcon name="pencil" size={16} color={colors.textSecondary} />
      <Text style={styles.label}>{LETTER_COPY.entryAction}</Text>
    </Pressable>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // SelfFindingEntryRow's slot and shape, so the two options read as one quiet group.
    row: {
      minHeight: HitTarget,
      marginHorizontal: Spacing.xl,
      paddingHorizontal: Spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      borderRadius: Radius.lg,
    },
    // A fill change, the surfaces' press language (GOO-440).
    rowPressed: { backgroundColor: colors.surfacePressed },
    // SelfFindingEntryRow's label. A bare fontWeight falls back to the system font; pair it with
    // the loaded bold face (GOO-502).
    label: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  });
