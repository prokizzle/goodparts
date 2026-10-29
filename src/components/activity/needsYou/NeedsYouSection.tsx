import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, type RefObject } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent, type ViewInstance } from 'react-native';
import { focusAccessibilityLater } from '../../../utils/accessibilityFocus';
import { Spacing } from '../../../design-tokens/spacing';
import { useTheme } from '../../../theme/ThemeContext';
import { useJournalStore } from '../../../store/journalStore';
import { useNetworkStatus } from '../../../hooks/useNetworkStatus';
import { PartMergeCard, PersonMergeCard } from './MergeCards';
import { RenameCard } from './RenameCard';
import { selectNeedsYou, type NeedsYouGroup } from './needsYouItems';
import { FINAL_DISMISS_NOTE, NEEDS_YOU_TITLE, needsYouSubtitle } from './needsYouCopy';
import { focusAfterCountChange, NeedsYouActedContext } from './needsYouFocus';
import { provenanceFor } from './provenance';
import type { FSEntry, FSMention, FSPart } from '../../../store/journalStoreTypes';

interface NeedsYouSectionProps {
  /** Reports the section's y in the screen's scroll content, for `?focus=needs-you`. */
  onLayout?: (e: LayoutChangeEvent) => void;
  /** The last card went after an action here: the screen moves focus on (to the queue heading). */
  onEmptiedAfterAction?: () => void;
}


/**
 * "Needs you" (GOO-941): every open decision a job produced, grouped Merge parts, Same person?,
 * Rename, above the unchanged job queue. It reads the one `serverPrompts` array the Home and
 * Mentions banners and Settings > Parts read, through the same selectors and action hooks, so
 * acting anywhere removes the card everywhere. Hidden when nothing is open (including while the
 * store is still loading): the queue is what the screen is for. Not a live region: on Android
 * that re-reads every card on each spinner or error, and arrivals are already announced by the
 * top bar, outcomes by the action hooks. The heading ref is what `?focus` and the post-action
 * focus move go to.
 */
export const NeedsYouSection = forwardRef<ViewInstance, NeedsYouSectionProps>(function NeedsYouSection(
  { onLayout, onEmptiedAfterAction },
  headingRef,
) {
  const { colors, type } = useTheme();
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  const entries = useJournalStore((s) => s.entries);
  const online = useNetworkStatus();
  const { groups, count } = useMemo(
    () => selectNeedsYou(serverPrompts, parts, mentions),
    [serverPrompts, parts, mentions],
  );
  // Its own ref, exposed to the screen, so the post-action focus works with or without one.
  const ownHeadingRef = useRef<ViewInstance>(null);
  useImperativeHandle(headingRef, () => ownHeadingRef.current as ViewInstance);
  const markActed = useRefocusAfterAction(count, ownHeadingRef, onEmptiedAfterAction);

  return (
    <NeedsYouActedContext.Provider value={markActed}>
    <View onLayout={onLayout}>
      {count > 0 ? (
        // The hairline closes the section off from the job queue below: a status screen with a
        // short list of decisions on top, not one to-do list (GOO-941).
        <View style={[styles.section, { borderBottomColor: colors.hairline }]}>
          <View ref={ownHeadingRef} accessible accessibilityRole="header" style={styles.head}>
            <Text style={[type.title2, { color: colors.textPrimary }]}>{NEEDS_YOU_TITLE}</Text>
            <Text style={[type.subheadline, styles.subtitle, { color: colors.textSecondary }]}>
              {needsYouSubtitle(count)}
            </Text>
          </View>
          <Text style={[type.footnote, styles.finalNote, { color: colors.textSecondary }]}>{FINAL_DISMISS_NOTE}</Text>
          {groups.map((group) => (
            <View key={group.kind} style={styles.group}>
              <Text accessibilityRole="header" style={[type.captionBoldLabel, styles.groupTitle, { color: colors.textSecondary }]}>
                {group.title}
              </Text>
              <GroupCards group={group} entries={entries} online={online} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
    </NeedsYouActedContext.Provider>
  );
});

/** Moves focus on when a card this section acted on goes away (see needsYouFocus.ts). */
function useRefocusAfterAction(
  count: number,
  headingRef: RefObject<ViewInstance | null>,
  onEmptied: (() => void) | undefined,
): () => void {
  const actedAt = useRef<number | null>(null);
  const previous = useRef(count);
  useEffect(() => {
    const target = focusAfterCountChange(previous.current, count, actedAt.current, Date.now());
    previous.current = count;
    if (!target) return;
    actedAt.current = null;
    if (target === 'screen') {
      onEmptied?.();
      return;
    }
    return focusAccessibilityLater(headingRef);
  }, [count, headingRef, onEmptied]);
  return useCallback(() => {
    actedAt.current = Date.now();
  }, []);
}

function GroupCards({
  group,
  entries,
  online,
}: {
  group: NeedsYouGroup<FSPart, FSMention>;
  entries: readonly FSEntry[];
  online: boolean;
}) {
  const cards =
    group.kind === 'partMerge'
      ? group.items.map((c) => (
          <PartMergeCard key={c.prompt.id} candidate={c} provenance={provenanceFor(c.prompt, entries)} online={online} />
        ))
      : group.kind === 'personMerge'
        ? group.items.map((c) => (
            <PersonMergeCard key={c.prompt.id} candidate={c} provenance={provenanceFor(c.prompt, entries)} online={online} />
          ))
        : group.items.map((s) => (
            <RenameCard key={s.prompt.id} suggestion={s} provenance={provenanceFor(s.prompt, entries)} online={online} />
          ));
  return <View style={styles.cards}>{cards}</View>;
}

const styles = StyleSheet.create({
  section: {
    marginHorizontal: Spacing.screenHorizontal,
    marginBottom: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xxl,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  head: { paddingHorizontal: Spacing.xs, marginBottom: Spacing.xs },
  subtitle: { marginTop: Spacing.xs },
  finalNote: { paddingHorizontal: Spacing.xs, marginTop: Spacing.xs },
  group: { marginTop: Spacing.lg },
  groupTitle: { marginBottom: Spacing.sm, marginLeft: Spacing.xs },
  cards: { gap: Spacing.md },
});
