import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { CrisisResourcesCard } from '../journal/CrisisResourcesCard';
import { VisitButton } from '../visit/VisitButton';
import { LETTER_COPY } from './letterCopy';

interface LetterDonePanelProps {
  /** Recorded rather than typed: only the take is stored yet, and it becomes a letter once transcribed. */
  recorded: boolean;
  /** The typed letter as it was saved, or null: it gets the crisis resources an entry would (GOO-760). */
  text: string | null;
  /** A part letter's part while the store holds it, for the optional Visit (GOO-601), else null. */
  visitPart: { id: string; name: string; roleCategory: string } | null;
  onBackHome: () => void;
}

/**
 * What replaces the letter once it is saved (GOO-787): where it went, the way home, and for a
 * letter to or from a part, an optional Visit with it. Nothing else: no count, no streak, and no
 * way to send or share it.
 */
export function LetterDonePanel({ recorded, text, visitPart, onBackHome }: LetterDonePanelProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View style={styles.panel}>
      <Text style={type.title3} accessibilityRole="header">
        {recorded ? LETTER_COPY.savedRecordedTitle : LETTER_COPY.savedTitle}
      </Text>
      <Text style={[type.body, styles.body]}>{recorded ? LETTER_COPY.savedRecordedBody : LETTER_COPY.savedBody}</Text>
      <CrisisResourcesCard texts={[text]} />
      {/* VisitButton names its part and hides itself on the Firebase fallback and for an exile
          without go-deeper consent, so the depth gate stays where it lives (visitPrompt.ts), and no
          heading is left standing over nothing. */}
      {visitPart ? (
        <View style={styles.visit}>
          <VisitButton partId={visitPart.id} partName={visitPart.name} roleCategory={visitPart.roleCategory} />
        </View>
      ) : null}
      <TouchableOpacity activeOpacity={ActiveOpacity} onPress={onBackHome} accessibilityRole="button" style={styles.back}>
        <Text style={[type.subheadline, styles.backText]}>{LETTER_COPY.backHome}</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    panel: { marginTop: Spacing.xxl },
    body: { marginTop: Spacing.sm, color: colors.textSecondary },
    visit: { marginTop: Spacing.lg, alignSelf: 'flex-start' },
    back: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start', marginTop: Spacing.lg },
    // The self-finding saved panel's way back. A bare fontWeight falls back to the system font;
    // pair it with the loaded bold face (GOO-502).
    backText: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.accentText },
  });
