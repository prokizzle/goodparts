import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { useJournalStore } from '../../store/journalStore';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { InlineError } from '../primitives/InlineError';
import { selectMergeCandidates, mergeCandidateName } from '../part/mergeCandidates';
import { offerMergeUndo } from '../part/mergeUndo';
import { useMergeCandidateActions } from '../part/useMergeCandidateActions';

export const MERGE_FAILED_MESSAGE = 'We couldn’t merge these parts. Please try again.';
export const DISMISS_FAILED_MESSAGE = 'We couldn’t dismiss this suggestion. Please try again.';

/** Surfaces the top "these two parts look like the same one" merge candidate on the
 *  home tab, above the insight and the prompt cards (GOO-305), so it's actionable
 *  without opening Parts management. Merge folds them (with a one-tap Undo); Dismiss retires the
 *  prompt. Renders nothing when there are no candidates. A failure shows inline,
 *  directly above the two actions, instead of a system alert.
 */
export function MergeCandidateBanner() {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const parts = useJournalStore((s) => s.parts);
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const mergeParts = useJournalStore((s) => s.mergeParts);
  const getUndoableMerge = useJournalStore((s) => s.getUndoableMerge);
  const undoMerge = useJournalStore((s) => s.undoMerge);
  const candidate = useMemo(
    () => selectMergeCandidates(serverPrompts, parts)[0] ?? null,
    [serverPrompts, parts],
  );
  // Merging permanently folds two parts, and the Undo offered afterwards is a lookup that
  // can come back empty — so confirm first, like every other merge surface.
  const actions = useMergeCandidateActions(
    candidate
      ? {
          promptId: candidate.prompt.id,
          confirmTitle: 'Merge parts?',
          confirmMessage: `Keep “${mergeCandidateName(candidate)}” and move every entry from “${candidate.primary.name}” and “${candidate.secondary.name}” onto it.`,
          merge: (expectedUid) =>
            mergeParts(candidate.primary.id, candidate.secondary.id, mergeCandidateName(candidate), expectedUid),
          afterMerge: () => void offerMergeUndo(candidate.primary.id, { getUndoableMerge, undoMerge }),
          mergeFailedMessage: MERGE_FAILED_MESSAGE,
          dismissFailedMessage: DISMISS_FAILED_MESSAGE,
          reportMergeFailure: Sentry.captureException,
          reportDismissFailure: Sentry.captureException,
        }
      : null,
  );
  if (!candidate) return null;

  const { primary, secondary } = candidate;
  const { busy, error, onMerge, onDismiss } = actions;

  return (
    <View style={styles.banner}>
      {/* GOO-438: sparkle stays `accent` — decorative ornament; the eyebrow
          text beside it (textSecondary ink) carries all the information, so
          this is not a 1.4.11 meaningful graphic. */}
      <View style={styles.head}>
        <GoodPartsIcon name="sparkles" size={15} color={colors.accent} />
        <Text style={[type.captionLabel, styles.eyebrow]} numberOfLines={1}>
          THESE MIGHT BE THE SAME PART
        </Text>
      </View>
      <Text style={styles.names} numberOfLines={2}>
        {primary.name} <Text style={styles.dot}>·</Text> {secondary.name}
      </Text>
      {error ? <InlineError message={error} style={styles.error} /> : null}
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={onMerge}
          disabled={busy !== null}
          style={[styles.mergeBtn, busy !== null && styles.disabled]}
          activeOpacity={ActiveOpacity}
          accessibilityLabel={`Merge ${primary.name} and ${secondary.name}`}
          accessibilityRole="button"
        >
          {busy === 'merge' ? (
            <ActivityIndicator size="small" color={colors.textOnPrimary} />
          ) : (
            <Text style={styles.mergeText}>Merge</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onDismiss}
          disabled={busy !== null}
          style={styles.dismissBtn}
          activeOpacity={ActiveOpacity}
          accessibilityLabel="Dismiss this suggestion"
          accessibilityRole="button"
        >
          <Text style={[styles.dismissText, busy !== null && styles.disabled]}>Not now</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    banner: {
      marginHorizontal: Spacing.xl,
      marginTop: Spacing.lg,
      padding: Spacing.lg,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceCard,
      borderWidth: 1,
      borderColor: colors.accent + '33',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    eyebrow: { color: colors.textSecondary, flexShrink: 1 },
    names: { marginTop: Spacing.sm, ...type.title3 },
    dot: { color: colors.textMuted },
    error: { marginTop: Spacing.md },
    actions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.lg },
    mergeBtn: {
      minWidth: 84,
      minHeight: HitTarget,
      paddingHorizontal: Spacing.xl,
      borderRadius: Radius.pill,
      backgroundColor: colors.accentDeep,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // GOO-437: on-accentDeep ink — textOnPrimary flips per palette (white was 2.67:1 in dark).
    mergeText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '700', color: colors.textOnPrimary },
    dismissBtn: { minHeight: HitTarget, paddingHorizontal: Spacing.sm, justifyContent: 'center' },
    dismissText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    disabled: { opacity: 0.5 },
  });
