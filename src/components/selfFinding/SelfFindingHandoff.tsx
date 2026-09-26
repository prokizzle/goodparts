import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { useJournalStore } from '../../store/journalStore';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { handoffParts, mayOfferHandoff } from './selfFindingHandoffParts';
import { SELF_FINDING_COPY, SELF_FINDING_LABELS } from './selfFindingCopy';

interface SelfFindingHandoffProps {
  /** The note as it was saved: one that reads as crisis offers no Visit. */
  note: string | null;
}

/**
 * The optional Visit after a saved practice (GOO-707): the parts seen most recently, each opening
 * its part Visit. Nothing is chosen for the user and nothing waits on this: with no part to offer,
 * or a crisis note, it renders nothing and "Back home" is the whole panel. Which parts, and why no
 * exile, is selfFindingHandoffParts.ts.
 *
 * The Visit replaces the practice rather than stacking on it. The practice is saved and has
 * nothing left to show, so leaving the Visit goes where leaving the practice would have.
 */
export function SelfFindingHandoff({ note }: SelfFindingHandoffProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const router = useRouter();
  const allParts = useJournalStore((s) => s.parts);
  const parts = mayOfferHandoff(note) ? handoffParts(allParts) : [];
  if (parts.length === 0) return null;

  return (
    <View style={styles.offer}>
      <Text style={type.headline} accessibilityRole="header">
        {SELF_FINDING_COPY.handoffTitle}
      </Text>
      <Text style={[type.body, styles.body]}>{SELF_FINDING_COPY.handoffBody}</Text>
      <View style={styles.list}>
        {parts.map((part) => (
          <TouchableOpacity
            key={part.id}
            activeOpacity={ActiveOpacity}
            onPress={() => router.replace({ pathname: '/visit/[partId]', params: { partId: part.id } })}
            style={styles.part}
            accessibilityRole="button"
            accessibilityLabel={SELF_FINDING_LABELS.handoffRow(part.name)}
            accessibilityHint={SELF_FINDING_COPY.handoffRowHint}
          >
            <GoodPartsIcon name="compass" size={15} color={colors.textSecondary} />
            <Text style={[type.subheadline, styles.partName]}>{part.name}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    offer: { marginTop: Spacing.xl },
    body: { marginTop: Spacing.xs, color: colors.textSecondary },
    list: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.md },
    // VisitButton's neutral pill, so the Visit reads as the same door it is on part detail.
    part: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: HitTarget,
      gap: Spacing.sm,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    // A bare fontWeight falls back to the system font; pair it with the loaded bold face (GOO-502).
    partName: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textPrimary },
  });
