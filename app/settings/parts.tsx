import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { roleCategoryToColor, ROLE_LABELS, type RoleKey } from '../../src/design-tokens/colors';
import { useJournalStore } from '../../src/store/journalStore';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { offerMergeUndo } from '../../src/components/part/mergeUndo';
import { selectMergeCandidates } from '../../src/components/part/mergeCandidates';
import { confirmDestructive, InlineError } from '../../src/components/primitives';
import type { ServerPrompt } from '../../src/supabase/journal';
import { captureSession, type SessionScope } from '../../src/store/sessionScope';
import {
  SettingsScreen,
  SettingsCard,
} from '../../src/components/settings/SettingsScreen';
import { HitTarget, Radius, Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { FontFamilies } from '../../src/design-tokens/typography';
import { selectRenameSuggestions } from '../../src/components/settings/renamePrompts';

type Part = {
  id: string;
  name: string;
  canonicalName?: string;
  roleCategory: string;
  summary?: string;
  frequency?: number;
  color?: string;
};

const MERGE_FAILED = 'We couldn’t merge these parts. Please try again.';
const DISMISS_FAILED = 'Couldn’t dismiss this suggestion. Please try again.';

// Turn a raw roleCategory (e.g. "self_energy") into a friendly label when the
// role isn't one of the known ROLE_LABELS keys.
function humanizeRole(roleCategory: string): string {
  const cleaned = roleCategory.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Unsettled';
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function roleLabel(roleCategory: string): string {
  // GOO-437: labels only — ROLE_LABELS is theme-free. hasOwn so a prototype-member
  // key (e.g. 'constructor') can't leak a function past the truthiness check.
  const key = roleCategory.toLowerCase();
  return Object.hasOwn(ROLE_LABELS, key) ? ROLE_LABELS[key as RoleKey] : humanizeRole(roleCategory);
}

/** One "these two look like the same part — merge?" suggestion with actions. */
function DuplicateRow({
  prompt,
  primary,
  secondary,
  isLast,
}: {
  prompt: ServerPrompt;
  primary: Part;
  secondary: Part;
  isLast: boolean;
}) {
  const { colors, type } = useTheme();
  const mergeParts = useJournalStore((s) => s.mergeParts);
  const resolvePrompt = useJournalStore((s) => s.resolvePrompt);
  const getUndoableMerge = useJournalStore((s) => s.getUndoableMerge);
  const undoMerge = useJournalStore((s) => s.undoMerge);
  const [busy, setBusy] = useState<'merge' | 'dismiss' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const suggestedName = prompt.payload?.suggestedName?.trim() || primary.name;

  const runMerge = async (offeredIn: SessionScope) => {
    // The confirm can be answered after an account switch; these ids belong to the account
    // that was current when it opened, so never send them through another account's writes.
    if (!offeredIn.isCurrent()) return;
    setBusy('merge');
    setError(null);
    try {
      await mergeParts(primary.id, secondary.id, suggestedName);
      // The follow-ups (retire, Undo offer) would act on whatever account is now current.
      if (!offeredIn.isCurrent()) return;
      // The merge succeeded — retiring the prompt is best-effort cleanup, not
      // part of the merge's success. Don't let its failure surface a misleading
      // "Merge failed"; the stale suggestion self-heals anyway (the worker
      // rewrites the open disambiguate set, and this screen filters out prompts
      // whose parts don't both still exist). Report the failure so it's not silent.
      await resolvePrompt(prompt.id, 'answered').catch((e) => Sentry.captureException(e));
      // Offer a one-tap Undo (GOO-312) — fire-and-forget so the extra lookup doesn't
      // keep the row busy after the merge already succeeded.
      void offerMergeUndo(primary.id, { getUndoableMerge, undoMerge });
    } catch {
      if (offeredIn.isCurrent()) setError(MERGE_FAILED);
    } finally {
      // Always un-freeze the buttons. On success the row usually unmounts as
      // `parts` reloads (React 18 no-ops setState then); if it doesn't, or on
      // any failure, the user can still retry.
      setBusy(null);
    }
  };

  // Confirm first: the Undo offered afterwards is a lookup that can come back
  // empty, so it is a convenience, not the safety net.
  const onMerge = () => {
    if (busy) return;
    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
    confirmDestructive({
      title: 'Merge parts?',
      message: `Keep “${suggestedName}” and move every entry from “${primary.name}” and “${secondary.name}” onto it.`,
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
    } catch {
      setError(DISMISS_FAILED);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View
      style={[
        styles.dupRow,
        !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
      ]}
    >
      <Text style={[type.body, { color: colors.textPrimary }]}>
        <Text style={styles.dupName}>{primary.name}</Text>
        {' and '}
        <Text style={styles.dupName}>{secondary.name}</Text>
        {' look like the same part.'}
      </Text>
      {prompt.payload?.reason ? (
        <Text style={[type.caption, styles.dupDetail, { color: colors.textSecondary }]} numberOfLines={3}>
          {prompt.payload.reason}
        </Text>
      ) : null}
      <Text style={[type.caption, styles.dupDetail, { color: colors.textMuted }]}>
        Merging keeps “{suggestedName}” and moves all entries onto it.
      </Text>

      <View style={styles.dupActions}>
        <Pressable
          onPress={onDismiss}
          disabled={busy !== null}
          accessibilityRole="button"
          accessibilityLabel="Dismiss duplicate suggestion"
          style={({ pressed }) => [styles.dupBtn, { opacity: busy && busy !== 'dismiss' ? 0.4 : pressed ? ActiveOpacity : 1 }]}
        >
          {busy === 'dismiss' ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <Text style={[type.body, { color: colors.textSecondary }]}>Not now</Text>
          )}
        </Pressable>
        <Pressable
          onPress={onMerge}
          disabled={busy !== null}
          accessibilityRole="button"
          accessibilityLabel={`Merge ${primary.name} and ${secondary.name}`}
          style={({ pressed }) => [
            styles.dupBtn,
            styles.dupBtnPrimary,
            { backgroundColor: colors.primary, opacity: busy && busy !== 'merge' ? 0.4 : pressed ? 0.85 : 1 },
          ]}
        >
          {busy === 'merge' ? (
            <ActivityIndicator size="small" color={colors.textOnPrimary} />
          ) : (
            <Text style={[type.body, styles.dupMergeLabel, { color: colors.textOnPrimary }]}>Merge</Text>
          )}
        </Pressable>
      </View>
      {error ? <InlineError message={error} style={styles.rowError} /> : null}
    </View>
  );
}

/** One "your part could use a clearer name" suggestion with rename / dismiss actions. */
function RenameSuggestionRow({
  prompt,
  part,
  suggestedName,
  isLast,
}: {
  prompt: ServerPrompt;
  part: Part;
  suggestedName: string;
  isLast: boolean;
}) {
  const { colors, type } = useTheme();
  const renamePart = useJournalStore((s) => s.renamePart);
  const mergeParts = useJournalStore((s) => s.mergeParts);
  const resolvePrompt = useJournalStore((s) => s.resolvePrompt);
  const getUndoableMerge = useJournalStore((s) => s.getUndoableMerge);
  const undoMerge = useJournalStore((s) => s.undoMerge);
  const [busy, setBusy] = useState<'rename' | 'dismiss' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Retiring the prompt is best-effort cleanup, not part of the rename's success —
  // the worker rewrites the open rename set and this screen drops prompts whose
  // part is gone, so a stale one self-heals. Report the failure so it's not silent.
  const retire = () =>
    resolvePrompt(prompt.id, 'answered').catch((e) => Sentry.captureException(e));

  const onRename = async () => {
    if (busy) return;
    setBusy('rename');
    setError(null);
    // Captured before `part.id` is sent: the rename, its collision Alert and the merge that
    // Alert offers can each finish after an account switch, and must then not act on the
    // previous account's part through the new account's writes.
    const session = captureSession(() => useJournalStore.getState().sessionIdentity());
    try {
      const res = await renamePart(part.id, suggestedName);
      if (!session.isCurrent()) {
        setBusy(null);
        return;
      }
      if (!res.collision) {
        await retire();
        setBusy(null);
        return;
      }
      if (!res.collisionPartId) {
        // Collision without a target id shouldn't happen; never report success.
        setError('That name conflicts with another part. Please try a different one.');
        setBusy(null);
        return;
      }
      // The suggested name already belongs to another part — offer to merge this
      // part into it (mirrors the part-detail collision→merge flow). `busy` stays
      // set so the row's buttons remain disabled while the alert is open AND while
      // the merge is in flight; every terminal action (cancel, dismiss, merge
      // done/failed) clears it, so a second tap can't re-enter mid-merge.
      const otherId = res.collisionPartId;
      Alert.alert(
        'Name already used',
        `Another part already uses “${suggestedName}”. Merge “${part.name}” into it?`,
        [
          { text: 'Not now', style: 'cancel', onPress: () => setBusy(null) },
          {
            text: 'Merge',
            style: 'destructive',
            onPress: () =>
              void (async () => {
                try {
                  if (!session.isCurrent()) return;
                  await mergeParts(otherId, part.id, suggestedName);
                  if (!session.isCurrent()) return;
                  await retire();
                  void offerMergeUndo(otherId, { getUndoableMerge, undoMerge });
                } catch {
                  if (session.isCurrent()) setError(MERGE_FAILED);
                } finally {
                  setBusy(null);
                }
              })(),
          },
        ],
        { cancelable: true, onDismiss: () => setBusy(null) },
      );
    } catch {
      setError('We couldn’t rename this part. Please try again.');
      setBusy(null);
    }
  };

  const onDismiss = async () => {
    if (busy) return;
    setBusy('dismiss');
    setError(null);
    try {
      await resolvePrompt(prompt.id, 'dismissed');
    } catch {
      setError(DISMISS_FAILED);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View
      style={[
        styles.dupRow,
        !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
      ]}
    >
      <Text style={[type.body, { color: colors.textPrimary }]}>
        <Text style={styles.dupName}>{part.name}</Text>
        {' could use a clearer name.'}
      </Text>
      {prompt.payload?.reason ? (
        <Text style={[type.caption, styles.dupDetail, { color: colors.textSecondary }]} numberOfLines={3}>
          {prompt.payload.reason}
        </Text>
      ) : null}
      <Text style={[type.caption, styles.dupDetail, { color: colors.textMuted }]}>
        Rename to “{suggestedName}”?
      </Text>

      <View style={styles.dupActions}>
        <Pressable
          onPress={onDismiss}
          disabled={busy !== null}
          accessibilityRole="button"
          accessibilityLabel="Dismiss rename suggestion"
          style={({ pressed }) => [styles.dupBtn, { opacity: busy && busy !== 'dismiss' ? 0.4 : pressed ? ActiveOpacity : 1 }]}
        >
          {busy === 'dismiss' ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <Text style={[type.body, { color: colors.textSecondary }]}>Not now</Text>
          )}
        </Pressable>
        <Pressable
          onPress={onRename}
          disabled={busy !== null}
          accessibilityRole="button"
          accessibilityLabel={`Rename ${part.name} to ${suggestedName}`}
          style={({ pressed }) => [
            styles.dupBtn,
            styles.dupBtnPrimary,
            { backgroundColor: colors.primary, opacity: busy && busy !== 'rename' ? 0.4 : pressed ? 0.85 : 1 },
          ]}
        >
          {busy === 'rename' ? (
            <ActivityIndicator size="small" color={colors.textOnPrimary} />
          ) : (
            <Text style={[type.body, styles.dupMergeLabel, { color: colors.textOnPrimary }]}>Rename</Text>
          )}
        </Pressable>
      </View>
      {error ? <InlineError message={error} style={styles.rowError} /> : null}
    </View>
  );
}

export default function PartsSettingsScreen() {
  const router = useRouter();
  const { colors, type } = useTheme();
  const parts = useJournalStore((s) => s.parts) as Part[];
  const serverPrompts = useJournalStore((s) => s.serverPrompts);

  const subtitle = `${parts.length} ${parts.length === 1 ? 'part' : 'parts'}`;

  // Duplicate suggestions whose BOTH parts still exist (a stale suggestion whose
  // part was already merged/deleted is silently dropped — its targets are soft refs).
  const duplicates = useMemo(() => selectMergeCandidates(serverPrompts, parts), [parts, serverPrompts]);

  // Rename suggestions (weak/generic part names) whose target part still exists.
  const renameSuggestions = useMemo(
    () => selectRenameSuggestions(serverPrompts, parts),
    [serverPrompts, parts],
  );

  return (
    <SettingsScreen title="Parts" subtitle={subtitle}>
      {duplicates.length > 0 && (
        <>
          <Text style={[type.sectionEyebrow, styles.dupHeader, { color: colors.textSecondary }]}>
            POSSIBLE DUPLICATES
          </Text>
          <SettingsCard>
            {duplicates.map((d, index) => (
              <DuplicateRow
                key={d.prompt.id}
                prompt={d.prompt}
                primary={d.primary}
                secondary={d.secondary}
                isLast={index === duplicates.length - 1}
              />
            ))}
          </SettingsCard>
        </>
      )}

      {renameSuggestions.length > 0 && (
        <>
          <Text style={[type.sectionEyebrow, styles.dupHeader, { color: colors.textSecondary }]}>
            SUGGESTED RENAMES
          </Text>
          <SettingsCard>
            {renameSuggestions.map((s, index) => (
              <RenameSuggestionRow
                key={s.prompt.id}
                prompt={s.prompt}
                part={s.part}
                suggestedName={s.suggestedName}
                isLast={index === renameSuggestions.length - 1}
              />
            ))}
          </SettingsCard>
        </>
      )}

      {parts.length === 0 ? (
        <SettingsCard>
          <View style={styles.emptyState}>
            <Text
              style={[
                type.body,
                { color: colors.textSecondary, textAlign: 'center' },
              ]}
            >
              No parts yet. They'll appear as you journal.
            </Text>
            <Pressable
              onPress={() => router.replace('/journal')}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.emptyAction,
                { backgroundColor: colors.primary },
                pressed && { opacity: ActiveOpacity },
              ]}
            >
              <Text style={[type.body, styles.dupMergeLabel, { color: colors.textOnPrimary }]}>
                Start journaling
              </Text>
            </Pressable>
          </View>
        </SettingsCard>
      ) : (
        <SettingsCard>
          {parts.map((part, index) => {
            const isLast = index === parts.length - 1;
            return (
              <Pressable
                key={part.id}
                accessibilityRole="button"
                onPress={() =>
                  router.push({ pathname: '/settings/part/[id]', params: { id: part.id } })
                }
                style={({ pressed }) => [
                  styles.row,
                  !isLast && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.hairline,
                  },
                  pressed && { opacity: ActiveOpacity },
                ]}
              >
                <View
                  style={[
                    styles.dot,
                    // GOO-437: themed — the dot follows the active palette.
                    { backgroundColor: roleCategoryToColor(colors, part.roleCategory) },
                  ]}
                />
                <View style={styles.rowText}>
                  <Text
                    style={[type.body, { color: colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    {part.name}
                  </Text>
                  <Text
                    style={[
                      type.caption,
                      styles.rowRole,
                      { color: colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {roleLabel(part.roleCategory)}
                  </Text>
                </View>
                <GoodPartsIcon name="chevronRight" size={22} color={colors.textMuted} style={styles.chevron} />
              </Pressable>
            );
          })}
        </SettingsCard>
      )}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  emptyState: {
    paddingVertical: Spacing.xxxl,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.lg,
  },
  emptyAction: {
    minHeight: HitTarget,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  rowText: {
    flex: 1,
  },
  rowRole: { marginTop: Spacing.xs },
  chevron: {
    fontSize: 22,
    lineHeight: 22,
    marginLeft: Spacing.sm,
  },
  dupHeader: {
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
    marginLeft: Spacing.xs,
  },
  dupRow: {
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.lg,
  },
  dupDetail: { marginTop: Spacing.xs },
  dupName: {
    fontFamily: FontFamilies.sansBold,
    fontWeight: '600',
  },
  dupActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.lg,
  },
  dupBtn: {
    minWidth: 84,
    minHeight: HitTarget,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  dupBtnPrimary: {
    paddingHorizontal: Spacing.xxl,
  },
  dupMergeLabel: {
    fontFamily: FontFamilies.sansBold,
    fontWeight: '600',
  },
  rowError: { marginTop: Spacing.sm },
});
