import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { roleCategoryToColor, ROLE_LABELS, type RoleKey } from '../../src/design-tokens/colors';
import { useJournalStore } from '../../src/store/journalStore';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import {
  mergeCandidateName,
  selectMergeCandidates,
  type MergeCandidate,
} from '../../src/components/part/mergeCandidates';
import { partMergeActionOptions } from '../../src/components/part/mergeActionOptions';
import { useMergeCandidateActions } from '../../src/components/part/useMergeCandidateActions';
import { InlineError } from '../../src/components/primitives';
import { useRenameSuggestionActions } from '../../src/components/settings/useRenameSuggestionActions';
import { CollectionConsentNoteAuto } from '../../src/components/consent/CollectionConsentNote';
import {
  KEEP_SEPARATE,
  KEEP_THIS_NAME,
  keepNameLabel,
  keepSeparateLabel,
  partMergeNote,
  promptReason,
  RENAME_NOTE,
  renameTitleLabel,
} from '../../src/components/activity/needsYou/needsYouCopy';
import { RenameTitle } from '../../src/components/activity/needsYou/RenameTitle';
import { useAnnounceError } from '../../src/hooks/useAnnounceError';
import {
  SettingsScreen,
  SettingsCard,
} from '../../src/components/settings/SettingsScreen';
import { HitTarget, Radius, Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { FontFamilies } from '../../src/design-tokens/typography';
import { selectRenameSuggestions, type RenameSuggestion } from '../../src/components/settings/renamePrompts';

type Part = {
  id: string;
  name: string;
  canonicalName?: string;
  roleCategory: string;
  summary?: string;
  frequency?: number;
  color?: string;
};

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

/** One "these two look like the same part — merge?" suggestion with actions. The same options
 *  and hook as the Home banner and the Needs you inbox, so all three act on the prompt row the
 *  same way, session checks included (GOO-941). */
function DuplicateRow({
  candidate,
  isLast,
}: {
  candidate: MergeCandidate<Part>;
  isLast: boolean;
}) {
  const { colors, type } = useTheme();
  const mergeParts = useJournalStore((s) => s.mergeParts);
  const getUndoableMerge = useJournalStore((s) => s.getUndoableMerge);
  const undoMerge = useJournalStore((s) => s.undoMerge);
  const { busy, error, onMerge, onDismiss } = useMergeCandidateActions(
    partMergeActionOptions(candidate, { mergeParts, getUndoableMerge, undoMerge, report: Sentry.captureException }),
  );
  const { prompt, primary, secondary } = candidate;
  const reason = promptReason(prompt);
  useAnnounceError(error);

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
      {reason ? (
        <Text style={[type.caption, styles.dupDetail, { color: colors.textSecondary }]} numberOfLines={3}>
          {reason}
        </Text>
      ) : null}
      <Text style={[type.caption, styles.dupDetail, { color: colors.textSecondary }]}>
        {partMergeNote(mergeCandidateName(candidate))}
      </Text>

      <RowActions
        busy={busy === 'merge' ? 'primary' : busy}
        primary={{ label: 'Merge', accessibilityLabel: `Merge ${primary.name} and ${secondary.name}`, onPress: onMerge }}
        dismiss={{
          label: KEEP_SEPARATE,
          accessibilityLabel: keepSeparateLabel(primary.name, secondary.name),
          onPress: () => void onDismiss(),
        }}
      />
      {error ? <InlineError message={error} style={styles.rowError} /> : null}
    </View>
  );
}

type RowAction = { label: string; accessibilityLabel: string; onPress: () => void };

/** The primary action, then the final dismiss: the same order as the Needs you inbox and the
 *  banners, so muscle memory from one surface never lands on the irreversible dismiss on another
 *  (GOO-941). */
function RowActions({
  busy,
  dismiss,
  primary,
}: {
  busy: 'primary' | 'dismiss' | null;
  dismiss: RowAction;
  primary: RowAction;
}) {
  const { colors, type } = useTheme();
  const disabled = busy !== null;
  return (
    <View style={styles.dupActions}>
      <Pressable
        onPress={primary.onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={primary.accessibilityLabel}
        accessibilityState={{ disabled, busy: busy === 'primary' }}
        style={({ pressed }) => [
          styles.dupBtn,
          styles.dupBtnPrimary,
          { backgroundColor: colors.primary, opacity: busy && busy !== 'primary' ? 0.4 : pressed ? 0.85 : 1 },
        ]}
      >
        {busy === 'primary' ? (
          <ActivityIndicator size="small" color={colors.textOnPrimary} />
        ) : (
          <Text style={[type.body, styles.dupMergeLabel, { color: colors.textOnPrimary }]}>{primary.label}</Text>
        )}
      </Pressable>
      <Pressable
        onPress={dismiss.onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={dismiss.accessibilityLabel}
        accessibilityState={{ disabled, busy: busy === 'dismiss' }}
        style={({ pressed }) => [styles.dupBtn, { opacity: busy && busy !== 'dismiss' ? 0.4 : pressed ? ActiveOpacity : 1 }]}
      >
        {busy === 'dismiss' ? (
          <ActivityIndicator size="small" color={colors.textSecondary} />
        ) : (
          <Text style={[type.body, { color: colors.textSecondary }]}>{dismiss.label}</Text>
        )}
      </Pressable>
    </View>
  );
}

/** One rename suggestion, headed "Current to Suggested": the same flow as the inbox's card. */
function RenameSuggestionRow({ suggestion, isLast }: { suggestion: RenameSuggestion<Part>; isLast: boolean }) {
  const { colors, type } = useTheme();
  const { busy, error, onRename, onDismiss } = useRenameSuggestionActions(suggestion);
  const { prompt, part, suggestedName } = suggestion;
  const reason = promptReason(prompt);
  useAnnounceError(error);

  return (
    <View
      style={[
        styles.dupRow,
        !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
      ]}
    >
      <Text
        style={[type.body, styles.dupName, { color: colors.textPrimary }]}
        accessibilityLabel={renameTitleLabel(part.name, suggestedName)}
      >
        <RenameTitle from={part.name} to={suggestedName} />
      </Text>
      {reason ? (
        <Text style={[type.caption, styles.dupDetail, { color: colors.textSecondary }]} numberOfLines={3}>
          {reason}
        </Text>
      ) : null}
      <Text style={[type.caption, styles.dupDetail, { color: colors.textSecondary }]}>{RENAME_NOTE}</Text>

      <RowActions
        busy={busy === 'rename' ? 'primary' : busy}
        primary={{
          label: 'Rename',
          accessibilityLabel: `Rename ${part.name} to ${suggestedName}`,
          onPress: () => void onRename(),
        }}
        dismiss={{ label: KEEP_THIS_NAME, accessibilityLabel: keepNameLabel(part.name), onPress: () => void onDismiss() }}
      />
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
      {/* A rename, or a merge under a name, sends the name: without the collection grant it is
          refused (GOO-918). One switch covers both sections. */}
      {duplicates.length > 0 || renameSuggestions.length > 0 ? (
        <CollectionConsentNoteAuto style={styles.collectionNote} />
      ) : null}
      {duplicates.length > 0 && (
        <>
          <Text style={[type.sectionEyebrow, styles.dupHeader, { color: colors.textSecondary }]}>
            POSSIBLE DUPLICATES
          </Text>
          <SettingsCard>
            {duplicates.map((d, index) => (
              <DuplicateRow key={d.prompt.id} candidate={d} isLast={index === duplicates.length - 1} />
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
              <RenameSuggestionRow key={s.prompt.id} suggestion={s} isLast={index === renameSuggestions.length - 1} />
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
  collectionNote: { marginBottom: Spacing.sm },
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
