import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import type { SelfFindingPrompt } from '../../services/selfFindingPrompts';
import { SurfaceCard } from '../primitives';
import { SELF_FINDING_COPY } from './selfFindingCopy';

interface SelfFindingPromptCardProps {
  prompt: SelfFindingPrompt;
  /** The intro line shows only at the start, before the user chose to close the practice. */
  showIntro: boolean;
}

/** The practice's one question at a time (GOO-706), in the Visit prompt card's shape. */
export function SelfFindingPromptCard({ prompt, showIntro }: SelfFindingPromptCardProps) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.root}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{SELF_FINDING_COPY.eyebrow}</Text>
      {showIntro ? (
        <Text style={[type.body, styles.intro, { color: colors.textSecondary }]}>{SELF_FINDING_COPY.intro}</Text>
      ) : null}
      <SurfaceCard style={styles.card}>
        <Text style={type.title3} accessibilityRole="header">
          {prompt.text}
        </Text>
      </SurfaceCard>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: Spacing.md },
  intro: { marginTop: Spacing.sm },
  card: { marginTop: Spacing.xl, padding: Spacing.cardPadding },
});
