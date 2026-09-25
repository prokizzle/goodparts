import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import type { RoleKey } from '../../design-tokens/colors';
import type { FSPart } from '../../store/journalStoreTypes';
import { PartChip, SkeletonCards, SurfaceCard } from '../primitives';
import type { VisitPromptChoice } from './visitPrompt';
import { VISIT_COPY } from './visitCopy';

interface VisitPromptCardProps {
  part: Pick<FSPart, 'name' | 'roleCategory' | 'color'>;
  /** Never 'unavailable': the screen shows its notice instead. */
  choice: Exclude<VisitPromptChoice, { kind: 'unavailable' }>;
}

/**
 * Who the Visit is with, and the question it asks (GOO-609). Until the question is known, a
 * placeholder stands in for it: an exile's prompt waits on its go-deeper consent, and is never
 * shown before the answer is 'granted'.
 */
export function VisitPromptCard({ part, choice }: VisitPromptCardProps) {
  const { colors, roles, type } = useTheme();
  // The part screen's chip. hasOwn: the cast lies for any role_category outside the five.
  const role = (part.roleCategory || 'unknown').toLowerCase() as RoleKey;
  const roleInfo = Object.hasOwn(roles, role) ? roles[role] : roles.unknown;
  return (
    <View style={styles.root}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{VISIT_COPY.eyebrow}</Text>
      <Text style={[type.title2, styles.name]}>{part.name}</Text>
      <View style={styles.chipRow}>
        <PartChip role={role} label={roleInfo.label} tone={part.color || roleInfo.color} compact />
      </View>
      {choice.kind === 'ready' ? (
        <SurfaceCard style={styles.card}>
          <Text style={[type.microWide, { color: colors.textSecondary }]}>{choice.prompt.title}</Text>
          <Text style={[type.title3, styles.question]} accessibilityRole="header">
            {choice.prompt.text}
          </Text>
        </SurfaceCard>
      ) : (
        <SkeletonCards count={1} lines={2} style={styles.card} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: Spacing.md },
  name: { marginTop: Spacing.xs },
  chipRow: { flexDirection: 'row', marginTop: Spacing.sm },
  card: { marginTop: Spacing.xl, padding: Spacing.cardPadding },
  question: { marginTop: Spacing.sm },
});
