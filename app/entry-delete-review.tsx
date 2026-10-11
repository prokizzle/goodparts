import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';
import { FontFamilies, Typography } from '../src/design-tokens/typography';
import { HitTarget, Radius, Spacing } from '../src/design-tokens/spacing';
import { ActiveOpacity } from '../src/design-tokens/interaction';
import { useTheme } from '../src/theme/ThemeContext';
import { useJournalStore } from '../src/store/journalStore';
import { captureSession } from '../src/store/sessionScope';
import { confirmDestructive } from '../src/components/primitives/confirmDestructive';
import { addAppBreadcrumb } from '../src/services/sentry';
import { isPersonDeleteUnavailable } from '../src/services/personDeleteAvailability';
import { deleteLibraryItems, libraryDeleteDeps, reloadAfterLibraryDelete } from '../src/services/libraryDelete';
import { clearReview, pendingReview } from '../src/services/entryDeleteReviewOffer';
import {
  choicesFor,
  itemCandidates,
  offerableItems,
  refreshedItems,
  reviewItemKey,
  reviewItems,
  selectedForDelete,
  withChoice,
  type ReviewChoice,
  type ReviewChoices,
  type ReviewItem,
} from '../src/services/entryDeleteReview';
import { readEntryDeleteReviewFacts, readRemainingLibraryRows } from '../src/supabase/entryDeleteReviewReads';
import {
  ENTRY_DELETE_REVIEW_COPY,
  deleteSelectedLabel,
  reviewConfirmTitle,
} from '../src/components/journal/libraryDeleteCopy';

/**
 * The review after a single-entry delete (GOO-1041): the parts and people that came only from the
 * deleted entry and were never shaped by hand. Nothing is chosen until the user chooses, and
 * nothing changes unless they delete. Opened from the "Entry deleted" receipt; its rows arrive
 * through entryDeleteReviewOffer, keyed by the route's token, never as params (they carry names).
 */
export default function EntryDeleteReview() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const deletePart = useJournalStore((s) => s.deletePart);
  const deletePerson = useJournalStore((s) => s.deletePerson);
  const loadAll = useJournalStore((s) => s.loadAll);

  // Read once, as the screen opens: the slot is cleared when it closes.
  const [review] = useState(() => pendingReview(token));
  // The session it opened under, which must also be the account the delete was offered to.
  const [openedIn] = useState(() => captureSession(() => useJournalStore.getState().sessionIdentity()));
  const [items, setItems] = useState<ReviewItem[]>(() => review?.items ?? []);
  const [choices, setChoices] = useState<ReviewChoices>(() => new Map());
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
      clearReview(token);
    },
    [token],
  );

  const stillOffered = useCallback(
    () => review !== null && openedIn.isCurrent() && openedIn.uid === review.uid,
    [review, openedIn],
  );

  // A stale token (the slot holds a newer review, or none) or another account: nothing to show.
  useEffect(() => {
    if (!stillOffered()) router.back();
  }, [stillOffered, router]);

  // Back from a part or person's page, where it may have been renamed, merged or deleted: read the
  // rows again and drop any no longer offered. A failed read keeps them; a delete checks anyway.
  const isFocused = useIsFocused();
  const wasFocused = useRef(isFocused);
  useEffect(() => {
    const returned = isFocused && !wasFocused.current;
    wasFocused.current = isFocused;
    if (!returned || !review || !stillOffered()) return;
    let alive = true;
    readEntryDeleteReviewFacts(itemCandidates(items), review.uid)
      .then((facts) => {
        if (!alive || !stillOffered()) return;
        const next = refreshedItems(items, reviewItems(facts));
        setItems(next);
        setChoices((current) => choicesFor(next, current));
      })
      .catch(() => {
        addAppBreadcrumb('entryDelete', 'review refresh failed', undefined, 'warning');
      });
    return () => {
      alive = false;
    };
    // `items` changes only through this read, and a change while focused is not a return, so
    // listing it re-reads nothing.
  }, [isFocused, items, review, stillOffered]);

  // Without delete_person a person cannot be deleted, so it is not offered; nothing is said.
  const shown = offerableItems(items, isPersonDeleteUnavailable());
  const selected = selectedForDelete(shown, choices);

  const close = () => router.back();

  const onKeepAll = () => {
    addAppBreadcrumb('entryDelete', 'review kept', { shown: shown.length });
    close();
  };

  const onDeleteSelected = () => {
    if (busy || selected.length === 0 || !review) return;
    const toDelete = selected;
    // Captured as the confirm opens: the Alert can be answered after an account switch.
    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
    confirmDestructive({
      title: reviewConfirmTitle(toDelete),
      message: ENTRY_DELETE_REVIEW_COPY.confirmBody,
      confirmLabel: ENTRY_DELETE_REVIEW_COPY.confirmLabel,
      cancelLabel: ENTRY_DELETE_REVIEW_COPY.confirmCancel,
      onConfirm: () => {
        if (!offeredIn.isCurrent() || offeredIn.uid !== review.uid) return;
        void (async () => {
          setBusy(true);
          // Each delete in turn, then one read: only a row the read no longer finds counts as gone.
          const deps = libraryDeleteDeps(
            { deletePart, deletePerson, loadAll: () => loadAll() },
            review.uid,
            readRemainingLibraryRows,
          );
          const outcome = await deleteLibraryItems(toDelete, deps);
          if (mounted.current) setBusy(false);
          if (!offeredIn.isCurrent()) return;
          // Counts only: never a name.
          addAppBreadcrumb('entryDelete', 'review delete', {
            selected: toDelete.length,
            deleted: outcome.deleted,
            failed: outcome.failed,
            unavailable: outcome.unavailable,
          });
          for (const e of outcome.errors) Sentry.captureException(e, { tags: { flow: 'entryDeleteReview' } });
          // Not over whatever screen the user went back to: the failure belongs to this one.
          if (outcome.failed > 0 && mounted.current) Alert.alert(ENTRY_DELETE_REVIEW_COPY.partialFailure);
          if (mounted.current) close();
          // One bounded reload for the whole batch, after the screen has closed.
          if (outcome.deleted + outcome.failed === 0) return;
          const reloadError = await reloadAfterLibraryDelete(deps);
          if (reloadError) Sentry.captureException(reloadError, { tags: { flow: 'entryDeleteReview' } });
        })();
      },
    });
  };

  const openItem = (item: ReviewItem) => {
    // Rename and merge live on these pages: part management for a part, person detail for a person.
    if (item.kind === 'part') router.push({ pathname: '/settings/part/[id]', params: { id: item.id } });
    else router.push({ pathname: '/mention/[id]', params: { id: item.id } });
  };

  const choose = (item: ReviewItem, choice: ReviewChoice) => setChoices((current) => withChoice(current, item, choice));

  return (
    <View style={[styles.fill, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={[type.title2, styles.title]} accessibilityRole="header">
          {ENTRY_DELETE_REVIEW_COPY.title}
        </Text>
        <Text style={[type.body, styles.lead, { color: colors.textSecondary }]}>{ENTRY_DELETE_REVIEW_COPY.body}</Text>

        <View style={styles.list}>
          {shown.map((item) => {
            const choice = choices.get(reviewItemKey(item));
            const kindLabel = item.kind === 'part' ? ENTRY_DELETE_REVIEW_COPY.kindPart : ENTRY_DELETE_REVIEW_COPY.kindPerson;
            return (
              <View key={reviewItemKey(item)} style={[styles.row, { borderColor: colors.hairline }]}>
                <TouchableOpacity
                  activeOpacity={ActiveOpacity}
                  onPress={() => openItem(item)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}, ${kindLabel}`}
                  style={styles.rowName}
                >
                  <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={2}>
                    {item.name}
                  </Text>
                  <Text style={[styles.kind, { color: colors.textMuted }]}>{kindLabel}</Text>
                </TouchableOpacity>
                <View style={styles.choices}>
                  {(['keep', 'delete'] as const).map((option) => {
                    const on = choice === option;
                    const label = option === 'keep' ? ENTRY_DELETE_REVIEW_COPY.keep : ENTRY_DELETE_REVIEW_COPY.delete;
                    const tone = option === 'delete' ? colors.errorText : colors.primary;
                    return (
                      <TouchableOpacity
                        key={option}
                        activeOpacity={ActiveOpacity}
                        onPress={() => choose(item, option)}
                        disabled={busy}
                        accessibilityRole="radio"
                        accessibilityLabel={`${label} ${item.name}`}
                        accessibilityState={{ checked: on, disabled: busy }}
                        style={[
                          styles.choice,
                          { borderColor: on ? tone : colors.hairline, backgroundColor: on ? tone + '1f' : 'transparent' },
                        ]}
                      >
                        <Text style={[styles.choiceText, { color: on ? tone : colors.textSecondary }]}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.md, borderTopColor: colors.hairline }]}>
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={onDeleteSelected}
          disabled={busy || selected.length === 0}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || selected.length === 0, busy }}
          // Outlined in the error ink, as the app's other destructive rows are, not a filled button.
          style={[styles.cta, { borderColor: colors.errorText, opacity: busy || selected.length === 0 ? 0.4 : 1 }]}
        >
          <Text style={[styles.ctaText, { color: colors.errorText }]}>{deleteSelectedLabel(selected.length)}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={onKeepAll}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          style={styles.secondary}
        >
          <Text style={[styles.secondaryText, { color: colors.accentText }]}>{ENTRY_DELETE_REVIEW_COPY.keepAll}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.background },
    body: { paddingHorizontal: Spacing.screenHorizontal, paddingTop: Spacing.xl, paddingBottom: Spacing.xxl },
    title: { color: colors.textPrimary },
    lead: { marginTop: Spacing.sm },
    list: { marginTop: Spacing.xl, gap: Spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
      padding: Spacing.md,
      borderRadius: Radius.lg,
      borderWidth: 1,
      backgroundColor: colors.surfaceCard,
    },
    rowName: { flex: 1, minHeight: HitTarget, justifyContent: 'center' },
    name: { fontFamily: Typography.headline.fontFamily, fontSize: 15 },
    kind: { fontFamily: FontFamilies.sansBold, fontSize: 11.5, fontWeight: '700', marginTop: 2 },
    choices: { flexDirection: 'row', gap: Spacing.xs },
    choice: {
      minHeight: HitTarget,
      minWidth: HitTarget,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.pill,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    choiceText: { fontFamily: FontFamilies.sansBold, fontSize: 13.5, fontWeight: '600' },
    footer: {
      paddingHorizontal: Spacing.screenHorizontal,
      paddingTop: Spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      gap: Spacing.xs,
    },
    cta: {
      minHeight: HitTarget,
      borderRadius: Radius.pill,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceCard,
    },
    ctaText: { fontFamily: Typography.headline.fontFamily, fontSize: 15 },
    secondary: { minHeight: HitTarget, alignItems: 'center', justifyContent: 'center' },
    secondaryText: { fontFamily: Typography.headline.fontFamily, fontSize: 15 },
  });
