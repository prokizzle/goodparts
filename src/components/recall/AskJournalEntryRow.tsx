import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { USE_SUPABASE } from '../../supabase/config';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { ASK_JOURNAL_ENABLED } from './askJournalFlag';
import { RECALL_COPY } from './recallCopy';

/**
 * "Ask your journal" on home (GOO-788), under the self-finding row and in its shape: a quiet
 * secondary option. Recall runs only when the user asks (unlike GOO-757's quote-back prompts).
 * Never disabled during a take, since asking never touches the microphone. Hidden until the
 * recall-answer function is deployed (ASK_JOURNAL_ENABLED) and on the Firebase fallback.
 */
export function AskJournalEntryRow() {
  const { colors } = useTheme();
  const router = useRouter();
  if (!USE_SUPABASE || !ASK_JOURNAL_ENABLED) return null;
  const styles = makeStyles(colors);
  return (
    <Pressable
      onPress={() => router.push('/ask')}
      accessibilityRole="button"
      accessibilityHint={RECALL_COPY.askRowHint}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <GoodPartsIcon name="search" size={16} color={colors.textSecondary} />
      <Text style={styles.label}>{RECALL_COPY.askRowLabel}</Text>
    </Pressable>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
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
    rowPressed: { backgroundColor: colors.surfacePressed },
    label: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  });
