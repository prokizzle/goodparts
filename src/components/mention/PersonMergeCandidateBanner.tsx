import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useJournalStore } from '../../store/journalStore';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { InlineError } from '../primitives/InlineError';
import { SectionLink } from '../primitives/SectionHead';
import { selectMergeCandidates } from '../part/mergeCandidates';
import { DISMISS_FAILED as SAVE_FAILED, PERSON_MERGE_FAILED, personMergeActionOptions } from '../part/mergeActionOptions';
import { useMergeCandidateActions } from '../part/useMergeCandidateActions';
import {
  DIFFERENT_PEOPLE,
  NEEDS_YOU_FOCUS,
  differentPeopleLabel,
  promptReason,
  SAME_PERSON,
  samePersonLabel,
  showViewAll,
  viewAllLabel,
  viewAllText,
} from '../activity/needsYou/needsYouCopy';
import { useNeedsYouCount } from '../activity/needsYou/useNeedsYouCount';
import { useAnnounceError } from '../../hooks/useAnnounceError';

export const MERGE_FAILED = PERSON_MERGE_FAILED;
export const DISMISS_FAILED = SAVE_FAILED;

/** Surfaces the top "these two might be the same person" disambiguation candidate on
 *  the Mentions tab (GOO-330), so it's actionable in context. Same person merges them
 *  (merge_persons keeps the primary's name) after a confirmation, because it cannot
 *  be undone; Different people retires the prompt for good (decision 024). Renders nothing when
 *  there are no candidates. A shortcut to the same prompt row as the "Needs you" inbox, which
 *  "View all" opens (GOO-941).
 */
export function PersonMergeCandidateBanner() {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const router = useRouter();
  const mentions = useJournalStore((s) => s.mentions);
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const mergePersons = useJournalStore((s) => s.mergePersons);
  const candidate = useMemo(
    () => selectMergeCandidates(serverPrompts, mentions, 'person')[0] ?? null,
    [serverPrompts, mentions],
  );
  const actions = useMergeCandidateActions(
    candidate ? personMergeActionOptions(candidate, { mergePersons, report: Sentry.captureException }) : null,
  );
  const needsYouCount = useNeedsYouCount();
  useAnnounceError(actions.error);
  if (!candidate) return null;

  const { primary, secondary } = candidate;
  const { busy, error, onMerge, onDismiss } = actions;
  const reason = promptReason(candidate.prompt);

  return (
    <View style={styles.banner}>
      {/* GOO-438: sparkle stays `accent` — decorative ornament; the eyebrow
          text beside it (textSecondary ink) carries all the information, so
          this is not a 1.4.11 meaningful graphic. */}
      <View style={styles.head}>
        <GoodPartsIcon name="sparkles" size={15} color={colors.accent} />
        <Text style={[type.captionLabel, styles.eyebrow]} numberOfLines={1}>THESE MIGHT BE THE SAME PERSON</Text>
        {/* In the eyebrow row, away from the final Different people, and only when there is more
            than this one decision to see (GOO-941). */}
        {showViewAll(needsYouCount) ? (
          <SectionLink
            label={viewAllText(needsYouCount)}
            accessibilityLabel={viewAllLabel(needsYouCount)}
            onPress={() => router.push({ pathname: '/activity', params: { focus: NEEDS_YOU_FOCUS } })}
            style={styles.viewAll}
          />
        ) : null}
      </View>
      <Text style={styles.names} numberOfLines={2}>
        {primary.name} <Text style={styles.dot}>·</Text> {secondary.name}
      </Text>
      {reason ? (
        <Text style={[type.callout, styles.reason]} numberOfLines={3}>
          {reason}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={onMerge}
          disabled={busy !== null}
          style={[styles.mergeBtn, busy !== null && styles.disabled]}
          activeOpacity={0.8}
          accessibilityLabel={samePersonLabel(primary.name, secondary.name)}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy !== null, busy: busy === 'merge' }}
        >
          {busy === 'merge' ? (
            <ActivityIndicator size="small" color={colors.textOnPrimary} />
          ) : (
            <Text style={styles.mergeText}>{SAME_PERSON}</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onDismiss}
          disabled={busy !== null}
          style={styles.dismissBtn}
          activeOpacity={0.7}
          accessibilityLabel={differentPeopleLabel(primary.name, secondary.name)}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy !== null }}
        >
          <Text style={[styles.dismissText, busy !== null && styles.disabled]}>{DIFFERENT_PEOPLE}</Text>
        </TouchableOpacity>
      </View>
      {error ? <InlineError message={error} style={styles.error} /> : null}
    </View>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    banner: {
      marginHorizontal: Spacing.screenHorizontal,
      marginBottom: Spacing.md,
      padding: Spacing.lg,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceCard,
      borderWidth: 1,
      borderColor: colors.accent + '33',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    eyebrow: { color: colors.textSecondary, flexShrink: 1 },
    viewAll: { marginLeft: 'auto' },
    names: { marginTop: Spacing.sm, ...type.title3 },
    dot: { color: colors.textMuted },
    reason: { marginTop: Spacing.sm, color: colors.textSecondary },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.md },
    mergeBtn: {
      minWidth: 84,
      minHeight: HitTarget,
      paddingHorizontal: Spacing.lg,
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
    error: { marginTop: Spacing.sm },
  });
