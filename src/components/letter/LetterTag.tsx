import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useJournalStore } from '../../store/journalStore';
import type { EntryLetter } from '../../data/model';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { LETTER_LABELS } from './letterCopy';
import { entryLetterLabel } from './letterLabel';

/**
 * Who a saved letter is to, by the live roster name when the store still holds its part or person
 * (letterLabel.ts), or null for an entry that is not a letter. A string, so the selector's answer
 * compares by value and a store change elsewhere does not re-render every card.
 */
export function useLetterLabel(letter: EntryLetter | undefined): string | null {
  return useJournalStore((s) => (letter ? entryLetterLabel(letter, s.parts, s.mentions) : null));
}

/**
 * The line that marks an entry as an unsent letter (GOO-787), on its feed card and on entry detail:
 * "Unsent letter · To The Critic". A label only: nothing here sends, shares or addresses it.
 */
export function LetterTag({ label, style }: { label: string; style?: StyleProp<ViewStyle> }) {
  const { colors, type } = useTheme();
  return (
    <View style={[styles.row, style]}>
      <GoodPartsIcon name="pencil" size={13} color={colors.textSecondary} />
      <Text style={[type.chipLabel, styles.text, { color: colors.textSecondary }]} numberOfLines={1}>
        {LETTER_LABELS.tag(label)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  // Sized by type.chipLabel, so it follows the in-app text size. A bare fontWeight falls back to the
  // system font; pair it with the loaded bold face (GOO-502).
  text: { flexShrink: 1, fontFamily: FontFamilies.sansBold, fontWeight: '600' },
});
