import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { useJournalStore } from '../../store/journalStore';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { InlineError } from '../primitives/InlineError';
import { confirmDestructive } from '../primitives/confirmDestructive';
import { captureSession, type SessionScope } from '../../store/sessionScope';
import { selectMergeCandidates, mergeCandidateName } from '../part/mergeCandidates';
import { offerMergeUndo } from '../part/mergeUndo';

export const MERGE_FAILED_MESSAGE = 'We couldn’t merge these parts. Please try again.';
export const DISMISS_FAILED_MESSAGE = 'We couldn’t dismiss this suggestion. Please try again.';

/** Surfaces the top "these two parts look like the same one" merge candidate on the
 *  journal, above the record card (GOO-305), so it's actionable without opening
 *  Parts management. Merge folds them (with a one-tap Undo); Dismiss retires the
 *  prompt. Renders nothing when there are no candidates. A failure shows inline,
 *  directly above the two actions, instead of a system alert.
 */
export function MergeCandidateBanner() {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const parts = useJournalStore((s) => s.parts);
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const mergeParts = useJournalStore((s) => s.mergeParts);
  const resolvePrompt = useJournalStore((s) => s.resolvePrompt);
  const getUndoableMerge = useJournalStore((s) => s.getUndoableMerge);
  const undoMerge = useJournalStore((s) => s.undoMerge);
  const [busy, setBusy] = useState<'merge' | 'dismiss' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const candidate = useMemo(
    () => selectMergeCandidates(serverPrompts, parts)[0] ?? null,
    [serverPrompts, parts],
  );
  if (!candidate) return null;

  const { prompt, primary, secondary } = candidate;
  const mergedName = mergeCandidateName(candidate);

  const runMerge = async (offeredIn: SessionScope) => {
    // The confirm can be answered after an account switch; these ids belong to the account
    // that was current when it opened, so never send them through another account's writes.
    if (!offeredIn.isCurrent()) return;
    setBusy('merge');
    setError(null);
    try {
      await mergeParts(primary.id, secondary.id, mergedName);
      if (!offeredIn.isCurrent()) return;
      // Retiring the prompt is best-effort cleanup, not part of the merge's success.
      await resolvePrompt(prompt.id, 'answered').catch((e) => Sentry.captureException(e));
      void offerMergeUndo(primary.id, { getUndoableMerge, undoMerge });
    } catch (e) {
      Sentry.captureException(e);
      if (offeredIn.isCurrent()) setError(MERGE_FAILED_MESSAGE);
    } finally {
      setBusy(null);
    }
  };

  // Merging permanently folds two parts, and the Undo offered afterwards is a lookup that
  // can come back empty — so confirm first, like every other merge surface.
  const onMerge = () => {
    if (busy) return;
    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
    confirmDestructive({
      title: 'Merge parts?',
      message: `Keep “${mergedName}” and move every entry from “${primary.name}” and “${secondary.name}” onto it.`,
      confirmLabel: 'Merge',
      onConfirm: () => void runMerge(offeredIn),
    });
  };

  const onDismiss = async () => {
    if (busy) return;
    setBusy('dismiss');
    setError(null);
    try {
      await resolvePrompt(prompt.id, 'dismissed');
    } catch (e) {
      Sentry.captureException(e);
      setError(DISMISS_FAILED_MESSAGE);
    } finally {
      setBusy(null);
    }
  };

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
