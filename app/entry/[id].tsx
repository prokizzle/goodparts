import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type RoleKey } from '../../src/design-tokens/colors';
import { HitTarget, hitSlopToReach, Radius, Spacing } from '../../src/design-tokens/spacing';
import { transcriptDisclosure } from '../../src/components/journal/transcriptDisclosure';
import { CrisisResourcesCard } from '../../src/components/journal/CrisisResourcesCard';
import { FontFamilies, Typography } from '../../src/design-tokens/typography';
import { useTheme } from '../../src/theme/ThemeContext';
import { InlineError, PartChip, SectionHead, SkeletonRows, SurfaceCard } from '../../src/components/primitives';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import * as Sentry from '@sentry/react-native';
import { useJournalStore } from '../../src/store/journalStore';
import { isRunningStatus, stageLabelForStatus } from '../../src/data/pipelineUtils';
import { entryDateLine, entryDisplayDate, statusBadge } from '../../src/components/journal/journalEntrySelectors';
import { isImportedEntry } from '../../src/data/entryProvenance';
import { ImportedTag } from '../../src/components/journalImport/ImportedTag';
import { ContentMenu } from '../../src/components/ContentMenu';
import { LetterTag, useLetterLabel } from '../../src/components/letter/LetterTag';
import { ReflectButton } from '../../src/components/ReflectButton';
import { SelectableReflectText } from '../../src/components/SelectableReflectText';
import { entrySubject } from '../../src/data/reflectSubject';
import { entryFields } from '../../src/services/contentActions';
import { entryReflectionCard } from '../../src/components/journal/entryReflectionCard';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { useKeyedLoad } from '../../src/hooks/useKeyedLoad';
import { accountDataKey, useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import { ENTRY_DETAIL_COPY, ENTRY_LOAD_ERROR_REVIEWED, entryLoadErrorMessage } from '../../src/components/journal/entryDetailCopy';
import { retryOutcome } from '../../src/services/reanalyzeGate';
import { markFirstCompletionSeen } from '../../src/services/firstCompletionSeen';
import { reflectionWatchDeadline } from '../../src/store/entryReflection';
import { USE_SUPABASE } from '../../src/supabase/config';
import { captureSession } from '../../src/store/sessionScope';
import { confirmDestructive } from '../../src/components/primitives/confirmDestructive';
import { isEntryDeleteUnavailable } from '../../src/services/entryDeleteAvailability';
import { deletableWhileRunning, needsWithdrawalAnswer } from '../../src/services/entryDeleteParked';
import { collectionWithdrawnFor } from '../../src/services/entryDeleteWithdrawal';
import {
  DELETE_ENTRY_COPY,
  DELETE_ENTRY_COPY_REVIEWED,
  deleteEntryActionVisible,
  entryDeletingProgressMessage,
  summarizeEntryDeletion,
} from '../../src/components/journal/deleteEntryCopy';
import { useAnnounceOnEnter } from '../../src/hooks/useAnnounceOnEnter';
import { addAppBreadcrumb } from '../../src/services/sentry';
import { offerableItems, reviewCandidates, type ReviewCandidates } from '../../src/services/entryDeleteReview';
import { isPersonDeleteUnavailable } from '../../src/services/personDeleteAvailability';
import { handOffReview, loadEntryDeleteReview } from '../../src/services/entryDeleteReviewOffer';
import { readEntryDeleteReviewFacts } from '../../src/supabase/entryDeleteReviewReads';
import { ENTRY_DELETE_REVIEW_COPY } from '../../src/components/journal/libraryDeleteCopy';

/** Shown when a retry failed for any reason other than the daily allowance. */
const RETRY_GENERIC_MESSAGE = 'Couldn\u2019t restart the analysis. Check your connection and try again.';

type EntryPart = {
  partId: string;
  name: string;
  roleCategory: string;
  quote: string | null;
  sentiment: number | null;
};
type EntryPerson = { personId: string | null; name: string; context: string | null };
type EntryAnalysisRows = { parts: EntryPart[]; persons: EntryPerson[] };

const NO_REVIEW_CANDIDATES: ReviewCandidates = { partIds: [], personIds: [] };

export default function EntryDetail() {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // The feed's page first, then an entry this screen read by id because the feed has not paged it
  // in (GOO-1047): quote-backs, recall, the system view and letters all open older entries.
  const feedEntry = useJournalStore((s) => s.entries.find((e) => e.id === id));
  const heldEntry = useJournalStore((s) => (id ? s.detachedEntries[id] : undefined));
  const entry = feedEntry ?? heldEntry;
  const loadEntry = useJournalStore((s) => s.loadEntry);
  // The read belongs to the account that asked: it waits for one (a cold-start link can mount this
  // before sign-in lands, and no account would read as "gone"), and a switch reads again.
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  const byId = useKeyedLoad(id, loadEntry, !entry && accountKey !== null);
  useResetOnAccountChange(accountKey, byId.retry);
  const pipeline = useJournalStore((s) => (id ? s.pipelineStatuses[id] : undefined));
  const watchPipeline = useJournalStore((s) => s.watchPipeline);
  const watchReflection = useJournalStore((s) => s.watchReflection);
  const loadEntryParts = useJournalStore((s) => s.loadEntryParts);
  const loadEntryPersons = useJournalStore((s) => s.loadEntryPersons);
  const retryEntry = useJournalStore((s) => s.retryEntry);
  const deleteEntry = useJournalStore((s) => s.deleteEntry);
  // Read from the store, not this screen's state: a delete outlives the screen that started it, and
  // reopening the entry while it runs must not offer Delete again (GOO-1040).
  const deletingInStore = useJournalStore((s) => !!id && s.entryDeletesInFlight.includes(id));
  // Whether this screen is still the one on top. A delete resolves after the user may have gone back
  // or opened another screen; only a screen still showing leaves with router.back().
  const isFocused = useIsFocused();
  const showingRef = useRef(false);
  useEffect(() => {
    showingRef.current = isFocused;
    return () => {
      showingRef.current = false;
    };
  }, [isFocused]);

  // Collapse state is keyed by the entry it was opened on, so opening one long
  // transcript never leaves the next entry expanded (GOO-380) — and, unlike a
  // reset effect, a pipeline finishing mid-read cannot collapse it either.
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const transcriptExpanded = !!id && expandedFor === id;
  // Keyed the same way: a failed retry on one entry must not show on the next.
  const [retryFailedFor, setRetryFailedFor] = useState<string | null>(null);
  const [retryMessage, setRetryMessage] = useState(RETRY_GENERIC_MESSAGE);
  // Keyed by entry id for the same reason as the two above, and it is the one that bites
  // hardest: an unkeyed boolean left the NEXT entry's retry button disabled while the first
  // entry's request was still in flight -- indefinitely, if that request never settled.
  const [retryingFor, setRetryingFor] = useState<string | null>(null);
  const retrying = !!id && retryingFor === id;
  // Keyed by entry for the same reasons as the retry state above (GOO-1040).
  const [deletingFor, setDeletingFor] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<{ entryId: string; message: string } | null>(null);
  // Set when a delete found the database without the RPCs; the flag module holds it for the run.
  const [deleteUnavailableSeen, setDeleteUnavailableSeen] = useState(false);

  // Prefer the live pipeline status (seeded by watchPipeline) over the possibly
  // stale entry.status, so the screen reacts the moment a stage completes.
  const liveStatus = pipeline?.status ?? entry?.status ?? 'unknown';
  const isEnriched = liveStatus === 'enriched';
  const isFailed = liveStatus === 'failed';
  // Only the known in-flight stages count as processing — 'unknown'/legacy
  // statuses are terminal and must not get stuck in the loading state.
  const isProcessing = !!entry && isRunningStatus(liveStatus);
  // A take a collection withdrawal holds at received or transcribing is not in flight (decision 032
  // step 1), so it can be deleted although its status reads as processing. Nor is an entry whose
  // delete was answered 'kept' (its stamp stays, its status frozen) once no withdrawal stands: the
  // delete is retried (GOO-1040). Asked only for such an entry, and only once the action can show;
  // until the answer lands it is treated as processing.
  const loadWithdrawn = useCallback(
    () => collectionWithdrawnFor(useJournalStore.getState().sessionIdentity().uid),
    [],
  );
  const deleteStamped = !!entry?.deletingAt;
  const withdrawal = useKeyedLoad(
    id,
    loadWithdrawn,
    !!entry && needsWithdrawalAnswer(liveStatus, deleteStamped) && USE_SUPABASE && DELETE_ENTRY_COPY_REVIEWED,
  );
  const withdrawn = withdrawal.view.status === 'ready' && withdrawal.view.value;
  const deletableAnyway =
    withdrawal.view.status === 'ready' &&
    deletableWhileRunning(liveStatus, { collectionWithdrawn: withdrawn, stamped: deleteStamped });

  // A held entry is refreshed by the pipeline watcher's reload, which it skips while another load
  // runs. When the live status has settled on something the held row does not say, read it again
  // (GOO-1047). Keyed on the two statuses, so a read that answers the same row does not repeat.
  const heldStatus = feedEntry ? undefined : heldEntry?.status;
  const settledStatus = pipeline?.status && !isRunningStatus(pipeline.status) ? pipeline.status : undefined;
  useEffect(() => {
    if (!id || !heldStatus || !settledStatus || heldStatus === settledStatus) return;
    loadEntry(id).catch(() => {
      // Reported by loadEntry; the screen keeps the row it has.
    });
  }, [id, heldStatus, settledStatus, loadEntry]);

  // Subscribe to live pipeline status only while a known stage is in flight.
  // (An external subscription — the one job an effect is for here.)
  useEffect(() => {
    if (!id || !isProcessing) return;
    return watchPipeline(id);
  }, [id, isProcessing, watchPipeline]);

  // The reflection is written after the entry reaches 'enriched', when the watcher above has
  // already stopped, so listen for it separately until the window closes (GOO-763). It listens
  // even when a reflection is showing, because a reanalysis can replace or clear it. The window
  // check reads the clock, so it runs in the effect, not in render; the watcher closes itself
  // at the deadline.
  //
  // Keyed on the stored reflection too. The pipeline watcher's reload on 'enriched' can read the
  // row before reflect-entry writes and land after the watcher applied the reflection, putting the
  // store back to none. Any change to the stored value restarts the watcher, whose first act is a
  // fresh read of the row, so an overwrite is repaired rather than left on Summary (Copilot on
  // #627). A restart after the watcher's own write reads the same value back and changes nothing.
  const finishedAtMs = pipeline?.finishedAt ?? entry?.updatedAt?.getTime();
  const storedReflection = entry?.analysis?.reflection;
  useEffect(() => {
    if (!id) return;
    const untilMs = reflectionWatchDeadline({ status: liveStatus, finishedAtMs }, Date.now());
    if (untilMs === undefined) return;
    return watchReflection(id, untilMs);
  }, [id, liveStatus, finishedAtMs, storedReflection, watchReflection]);

  // Someone reading an enriched entry has seen what enrichment produces, which is all the
  // one-time first-completion handoff (GOO-381) exists to show. Burning its flag here stops
  // home pushing this entry again when they go back to it (GOO-726).
  const readingEnriched = !!entry && isEnriched;
  useEffect(() => {
    if (!readingEnriched) return;
    void markFirstCompletionSeen().catch((e: unknown) => {
      Sentry.captureException(e, { tags: { flow: 'firstCompletionSeen' } });
    });
  }, [readingEnriched]);

  // Per-entry parts + people, once analysis is complete. Keyed by id, so quick
  // navigation can never show another entry's rows, and a failure is its own
  // state rather than "No parts".
  const loadAnalysisRows = useCallback(
    (entryId: string): Promise<EntryAnalysisRows> =>
      Promise.all([loadEntryParts(entryId), loadEntryPersons(entryId)]).then(([parts, persons]) => ({ parts, persons })),
    [loadEntryParts, loadEntryPersons],
  );
  const analysisRows = useKeyedLoad(id, loadAnalysisRows, isEnriched);
  const rows = analysisRows.view.status === 'ready' ? analysisRows.view.value : null;
  const parts = rows?.parts ?? [];
  const persons = rows?.persons ?? [];
  // Who an unsent letter is to (GOO-787), by the live roster name when the store still holds it.
  const letterLabel = useLetterLabel(entry?.letter);
  const deleting = !!id && (deletingFor === id || deletingInStore);
  // Above the not-found return, as every hook is: a confirmed delete drops the entry mid-render.
  // GRK-17: a visible line while the delete runs, spoken as it starts (not when a screen opens on a
  // delete already running: nothing the user just did started it).
  const deletingLine = deleting ? entryDeletingProgressMessage(DELETE_ENTRY_COPY_REVIEWED) : null;
  useAnnounceOnEnter(deletingLine !== null, deletingLine ?? '');

  if (!entry) {
    // Gone only when the server said so; a failed read is not a missing entry.
    const confirmedGone = !id || (byId.view.status === 'ready' && byId.view.value === null);
    const failed = !!id && byId.view.status === 'error';
    return (
      <View style={[styles.notFound, { paddingTop: insets.top + Spacing.xxxl }]}>
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        {confirmedGone ? (
          <>
            <Text style={[type.title2, styles.notFoundTitle]}>{ENTRY_DETAIL_COPY.notFoundTitle}</Text>
            <Text style={[type.subheadline, styles.notFoundBody]}>{ENTRY_DETAIL_COPY.notFoundBody}</Text>
          </>
        ) : failed ? (
          <InlineError message={entryLoadErrorMessage(ENTRY_LOAD_ERROR_REVIEWED)} onRetry={byId.retry} style={styles.notFoundBody} />
        ) : (
          <SkeletonRows />
        )}
      </View>
    );
  }

  // An import is dated by when it was written and marked as past writing (GOO-784, decision 017).
  const imported = isImportedEntry(entry);
  const fmt = entryDisplayDate(entry);
  // GOO-438: badge colour is a text duty, resolved through the active palette.
  const badge = statusBadge(colors, liveStatus);
  const analysis = entry.analysis;
  const reflectionCard = entryReflectionCard(analysis);
  const mood = analysis?.mood?.primary;
  const themes = analysis?.themes ?? [];
  const fraction = pipeline?.fraction ?? 0;
  const errorMessage = entry.analysisError || pipeline?.errorMessage;
  // No `|| ''` — the signature takes null/undefined, which is the shape a still-transcribing
  // entry actually has. Coercing here would hide that from the type system.
  const disclosure = transcriptDisclosure(entry.transcript, transcriptExpanded);

  const onRetryAnalysis = () => {
    // In-flight guard. The button stays enabled until retryEntry's RPC AND its loadAll
    // settle, which is long enough to double-tap through. The server bills the first call
    // as the free failed-entry retry and every concurrent one as a metered re-run, so an
    // accidental double tap spends the user's daily allowance and enqueues duplicate
    // pipelines. JobErrorPanel already guards this way.
    if (!id || retrying || deleting) return;
    setRetryingFor(id);
    setRetryFailedFor(null);
    void retryEntry(id).catch((e) => {
      // A spent daily allowance is the server refusing on purpose, not a fault: it gets
      // its own copy and stays out of Sentry (GOO-659).
      const outcome = retryOutcome(e, RETRY_GENERIC_MESSAGE);
      if (outcome.report) Sentry.captureException(e, { tags: { flow: 'entryRetry', entryId: id } });
      setRetryMessage(outcome.message);
      setRetryFailedFor(id);
      // Clear only if this entry is still the one in flight: navigating away and back
      // during a slow retry must not clear a NEWER entry's pending state.
    }).finally(() => setRetryingFor((current) => (current === id ? null : current)));
  };

  const onDeleteEntry = () => {
    if (!id || deleting) return;
    const entryId = id;
    const statusAtOffer = liveStatus;
    const withdrawnAtOffer = withdrawn;
    const stampedAtOffer = deleteStamped;
    // The keys a take is admitted under, read now: a confirmed delete links this phone's held takes
    // to the entry by them after the row is gone (entryDeleteTakeLink). With neither (a placeholder
    // row, say), none are passed, so the delete keeps the fail-safe rule for held takes.
    const keysAtOffer =
      entry.clientSubmitKey || entry.audioObjectKey
        ? { clientSubmitKey: entry.clientSubmitKey ?? null, audioObjectKey: entry.audioObjectKey ?? null }
        : undefined;
    // The parts and people this entry named, read before the delete takes its links (GOO-1041). Only
    // these are asked about afterwards, and only through a fresh server read. The screen's rows when
    // they have loaded; otherwise read now, while the confirm is open, and awaited before the delete
    // starts, so a quick delete still finds them. A failed read offers no review.
    const candidatesAtOffer: Promise<ReviewCandidates> = rows
      ? Promise.resolve(reviewCandidates(rows.parts, rows.persons))
      : loadAnalysisRows(entryId).then(
          (read) => reviewCandidates(read.parts, read.persons),
          () => NO_REVIEW_CANDIDATES,
        );
    // Captured as the confirm opens, as the part delete does: the Alert can be answered after an
    // account switch, and the delete must never run under the account that is current then.
    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
    confirmDestructive({
      title: DELETE_ENTRY_COPY.confirmTitle,
      message: DELETE_ENTRY_COPY.confirmMessage,
      confirmLabel: DELETE_ENTRY_COPY.confirmLabel,
      onConfirm: () => {
        if (!offeredIn.isCurrent()) return;
        setDeletingFor(entryId);
        setDeleteError(null);
        // An earlier Retry line no longer holds once a delete starts: its result says what is true.
        setRetryFailedFor((current) => (current === entryId ? null : current));
        void (async () => {
          const candidates = await candidatesAtOffer;
          return deleteEntry(entryId, {
            liveStatus: statusAtOffer,
            expectedUid: offeredIn.uid,
            collectionWithdrawn: withdrawnAtOffer,
            deleteStamped: stampedAtOffer,
            entryKeys: keysAtOffer,
          }).then((result) => ({ result, candidates }));
        })()
          .then(async ({ result, candidates }) => {
            if (!offeredIn.isCurrent()) return;
            const summary = summarizeEntryDeletion(result);
            if (summary.presentation === 'inline') {
              // Expected refusals are the server or this phone saying "not yet": no Sentry (GOO-659).
              if (summary.hideAction) setDeleteUnavailableSeen(true);
              setDeleteError({ entryId, message: summary.message });
              return;
            }
            // Leave before the review read: the store has dropped the entry, and this screen would
            // show its loading and "not found" states while the read runs.
            if (summary.leave && showingRef.current) router.back();
            // GOO-1041: after a confirmed delete only, the parts and people that came from this
            // entry alone and were never shaped by hand. Any failed read offers nothing.
            const review = await loadEntryDeleteReview(result.kind, candidates, (c) =>
              readEntryDeleteReviewFacts(c, offeredIn.uid),
            );
            if (!offeredIn.isCurrent()) return;
            if (review.error) addAppBreadcrumb('entryDelete', 'review read failed', undefined, 'warning');
            // People are not offered once delete_person is known missing, before deciding to offer:
            // a people-only review would otherwise open blank.
            const offered = offerableItems(review.items, isPersonDeleteUnavailable());
            if (offered.length > 0) {
              // Counts only: the rows carry names.
              addAppBreadcrumb('entryDelete', 'review offered', {
                parts: offered.filter((i) => i.kind === 'part').length,
                people: offered.filter((i) => i.kind === 'person').length,
              });
              const token = handOffReview(offeredIn.uid, offered);
              Alert.alert(summary.title, summary.message, [
                // The receipt's own dismiss button, as before; the review is the second.
                { text: 'OK' },
                {
                  text: ENTRY_DELETE_REVIEW_COPY.offerLabel,
                  onPress: () => router.push({ pathname: '/entry-delete-review', params: { token } }),
                },
              ]);
            } else {
              Alert.alert(summary.title, summary.message);
            }
          })
          .catch((e: unknown) => {
            if (!offeredIn.isCurrent()) return;
            Sentry.captureException(e, { tags: { flow: 'entryDelete', entryId } });
            setDeleteError({ entryId, message: DELETE_ENTRY_COPY.errorMessage });
          })
          .finally(() => setDeletingFor((current) => (current === entryId ? null : current)));
      },
    });
  };
  // Hidden while the copy is unreviewed (GRK-10), off Supabase, without the RPCs, and while the
  // entry is still being processed, unless a withdrawal parked it or a kept delete stamped it.
  const showDelete = deleteEntryActionVisible({
    reviewed: DELETE_ENTRY_COPY_REVIEWED,
    useSupabase: USE_SUPABASE,
    rpcMissing: deleteUnavailableSeen || isEntryDeleteUnavailable(),
    isProcessing: isProcessing && !deletableAnyway,
  });
  const deleteActions = showDelete
    ? [{ id: 'delete', label: DELETE_ENTRY_COPY.actionLabel, destructive: true, onPress: onDeleteEntry }]
    : [];

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: Spacing.xxxl }}
      style={{ backgroundColor: colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back to Journal"
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          <Text style={styles.backText}>Journal</Text>
        </TouchableOpacity>
        <View style={[styles.statusBadge, { backgroundColor: badge.color + '22' }]}>
          <Text style={[styles.statusBadgeText, { color: badge.color }]}>{badge.label}</Text>
        </View>
        {/* Renders nothing until there is something to copy — an entry still
            transcribing has no fields (GOO-366). */}
        {/* An unsent letter is copy-only: it never leaves through the share sheet (GOO-787). Nor
            does imported past writing (GOO-784: no share of the imported corpus). */}
        <ContentMenu
          fields={entryFields(entry)}
          shareHeading={entry.title || fmt.date}
          contentLabel="entry"
          shareable={!entry.letter && !imported}
          actions={deleteActions}
          actionsHint={DELETE_ENTRY_COPY.menuHintActions}
          disabled={deleting}
          busy={deleting}
        />
      </View>

      <View style={styles.body}>
        {/* GOO-449: the screen's PRIMARY level — title (28 serif) over the
            title2 it shared with everything else; largest-to-smallest on this
            screen moves from 1.69:1 to 2.15:1. */}
        <Text style={type.title}>{entry.title || fmt.date}</Text>
        <Text style={[type.subheadline, styles.dateLine]}>
          {entryDateLine(fmt, Boolean(entry.title))}
        </Text>
        {letterLabel ? <LetterTag label={letterLabel} style={styles.letterTag} /> : null}
        {imported ? <ImportedTag style={styles.letterTag} /> : null}
        {deletingLine ? (
          // A polite live region as well as the one-shot announcement: a second route to screen
          // readers (Android reads live regions; VoiceOver hears the announcement).
          <Text
            accessibilityLiveRegion="polite"
            style={[type.footnote, styles.deletingLine, { color: colors.textSecondary }]}
          >
            {deletingLine}
          </Text>
        ) : null}
        {deleteError?.entryId === id ? <InlineError message={deleteError.message} style={styles.deleteError} /> : null}

        {isProcessing && (
          <SurfaceCard style={styles.statusCard}>
            {/* Same copy the feed shows for this stage — one table, in
                ENTRY_STAGES (GOO-428). */}
            <Text style={type.headline}>
              {stageLabelForStatus(liveStatus) ?? 'Tending to this entry…'}
            </Text>
            <Text style={[type.subheadline, styles.statusBody]}>
              Still working through what came up.
            </Text>
            <View style={styles.track}>
              <View
                style={[styles.trackFill, { width: `${Math.round(fraction * 100)}%` }]}
              />
            </View>
          </SurfaceCard>
        )}

        {isFailed && (
          <SurfaceCard style={[styles.statusCard, styles.failedCard]}>
            <Text style={[type.headline, { color: colors.errorText }]}>This one needs you</Text>
            <Text style={[type.subheadline, styles.statusBody]}>
              {errorMessage || 'Something went wrong while analyzing this entry.'}
            </Text>
            <TouchableOpacity activeOpacity={ActiveOpacity}
              style={styles.retryBtn}
              onPress={onRetryAnalysis}
              // A delete under way stamps the entry, so a retry now could only meet entry_deleting.
              disabled={retrying || deleting}
              accessibilityRole="button"
              accessibilityState={{ disabled: retrying || deleting, busy: retrying }}
              accessibilityLabel="Retry analysis"
            >
              {/* GOO-437: on-primary-fill ink — flips with the palette. */}
              <GoodPartsIcon name="refresh" size={15} color={colors.textOnPrimary} />
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
            {retryFailedFor === id ? (
              <InlineError message={retryMessage} style={styles.retryError} />
            ) : null}
          </SurfaceCard>
        )}

        {/* GOO-649, decision 019: above the feel and the reflection, so the user reads it
            before any model-written text about this entry. Not gated on isEnriched, because
            the transcript exists before analysis does. */}
        {/* Keyed by entry: this dynamic route re-renders for the next entry rather than
            remounting, and a failed-open message from one entry must not show on another.
            The remount also cancels the old card's pending taps. */}
        <CrisisResourcesCard key={entry.id} texts={[entry.transcript, analysis?.summary, analysis?.reflection]} />

        {isEnriched && (mood || themes.length > 0) && (
          <>
            <SectionHead title="The feel" style={styles.section} />
            <View style={styles.chipWrap}>
              {/* GOO-438: chip tone paints the chip's label text — accentDeep
                  measured 2.82:1 on the light surface, so the mood chip moves
                  to accentText. Themes stay neutral so the view carries one
                  accent hue; the label carries the meaning. */}
              {mood && <PartChip label={mood} tone={colors.accentText} />}
              {themes.map((t) => (
                <PartChip key={t} label={t} tone={colors.textSecondary} />
              ))}
            </View>
          </>
        )}

        {isEnriched && reflectionCard && (
          <>
            <SectionHead title={reflectionCard.title} style={styles.section} />
            <SurfaceCard style={styles.card}>
              <Text style={type.body}>{reflectionCard.text}</Text>
            </SurfaceCard>
          </>
        )}

        {isEnriched && (
          <>
            <SectionHead title="Parts that showed up" style={styles.section} />
            {analysisRows.view.status === 'loading' ? (
              <SkeletonRows count={2} style={styles.partsLoading} />
            ) : analysisRows.view.status === 'error' ? (
              <InlineError
                message="Couldn’t load the parts and people for this entry."
                onRetry={analysisRows.retry}
              />
            ) : parts.length === 0 ? (
              <View style={styles.partsEmpty}>
                <Text style={type.subheadline}>No parts surfaced in this entry.</Text>
                <TouchableOpacity
                  activeOpacity={ActiveOpacity}
                  onPress={() => router.push('/parts')}
                  style={styles.emptyAction}
                  accessibilityRole="button"
                >
                  <Text style={styles.emptyActionText}>See all your parts</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.partList}>
                {parts.map((p, i) => (
                  <View key={`${p.partId}-${i}`} style={styles.partRow}>
                    <TouchableOpacity
                      activeOpacity={ActiveOpacity}
                      onPress={() => router.push({ pathname: '/part/[id]', params: { id: p.partId } })}
                      accessibilityRole="button"
                      accessibilityLabel={`Open the ${p.name} part`}
                      style={styles.partChipTouch}
                      hitSlop={PART_CHIP_SLOP}
                    >
                      <PartChip role={p.roleCategory as RoleKey} label={p.name} />
                    </TouchableOpacity>
                    {p.quote ? <Text style={styles.quote}>{`“${p.quote}”`}</Text> : null}
                  </View>
                ))}
              </View>
            )}
          </>
        )}

        {isEnriched && persons.length > 0 && (
          <>
            <SectionHead title="People & places" style={styles.section} />
            <View style={styles.partList}>
              {persons.map((person, i) => (
                <View key={person.personId ?? `${person.name}-${i}`} style={styles.personRow}>
                  <Text style={styles.personName}>{person.name}</Text>
                  {person.context ? (
                    <Text style={styles.personContext}>{person.context}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          </>
        )}

        {/* Last, and collapsed (GOO-380). This used to sit third, above the reflection and
            the parts, so everything the app contributed was below an unbounded wall of the
            user's own words. The transcript stays reachable and unedited — it is the
            evidence the per-part quotes come from — it just stops being the headline. The
            two-line peek is deliberate: checking the transcriber heard a name correctly is
            a real job on this screen, and a bare "Show transcript" row hides it. */}
        <SectionHead title="What you said" style={styles.section} />
        <SurfaceCard style={styles.card}>
          {entry.transcript ? (
            disclosure.collapsible && !transcriptExpanded ? (
              <Text style={type.journalBody} numberOfLines={disclosure.numberOfLines}>
                {entry.transcript}
              </Text>
            ) : (
              <SelectableReflectText
                key={entry.id}
                text={entry.transcript}
                parent={{ kind: 'entry', id: entry.id }}
                style={type.journalBody}
                accessibilityLabel="Transcript. Select a phrase to reflect on it."
              />
            )
          ) : (
            <Text style={type.journalBody}>—</Text>
          )}
          {disclosure.collapsible && (
            <TouchableOpacity activeOpacity={ActiveOpacity}
              onPress={() => setExpandedFor(transcriptExpanded ? null : id)}
              style={styles.transcriptToggle}
              accessibilityRole="button"
              accessibilityLabel={disclosure.accessibilityLabel}
              accessibilityState={{ expanded: transcriptExpanded }}
            >
              <Text style={styles.transcriptToggleText}>{disclosure.toggleLabel}</Text>
            </TouchableOpacity>
          )}
        </SurfaceCard>

        {/* Last on the screen, deliberately. GOO-380 moved the transcript to the bottom so
            the reply leads; putting the invitation above it would push the reply back down
            for the sake of an action nobody wants before they have read anything. Having
            read to the end is exactly when there is something more to say. */}
        {/* Only once the pipeline has finished. A still-processing entry has no summary
            and often no title, so the modal would open on a heading of "This entry" and a
            raw transcript fragment — inviting reflection on something the app has not
            finished reading itself. A failed entry has even less. */}
        {isEnriched && <ReflectButton subject={entrySubject(entry)} style={styles.reflect} />}
      </View>
    </ScrollView>
  );
}

// Width is content-driven but a chip (padding + dot + a short part name) is credibly
// >= 44, so it gets zero horizontal slop; only the 24pt visual height needs extending.
// Width floor 36, not HitTarget: part names are user-editable down to 1-2
// characters, and a 2-char chip measures ~35-42pt — narrower than the chrome
// suggests. 4pt/side of horizontal slop covers the short-name case.
const PART_CHIP_SLOP = hitSlopToReach(36, 24);

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
  notFound: { flex: 1, backgroundColor: colors.background, paddingHorizontal: Spacing.screenHorizontal },
  notFoundTitle: { marginTop: Spacing.xxl },
  notFoundBody: { marginTop: Spacing.sm },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.screenHorizontal,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  backBtn: {
    paddingVertical: Spacing.xs,
    paddingRight: Spacing.md,
    minHeight: HitTarget,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
  statusBadge: { paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, borderRadius: Radius.sm },
  statusBadgeText: { fontFamily: FontFamilies.sansBold, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  body: { paddingHorizontal: Spacing.screenHorizontal },
  // Date and time: tabular so digits don't jitter between entries.
  dateLine: { marginTop: Spacing.xs, fontVariant: ['tabular-nums'] },
  letterTag: { marginTop: Spacing.sm },
  reflect: { marginTop: Spacing.xxl, alignSelf: 'flex-start' },
  // GOO-449: grouping is SHOWN by spacing, not asserted by the heading — a
  // section separates from the previous group by 32 and binds to its own
  // content by 8 (4:1), against 8-12pt gaps within a group.
  section: { paddingHorizontal: 0, paddingTop: Spacing.xxxl, paddingBottom: Spacing.sm },
  card: { padding: Spacing.cardPadding },
  // Inside the transcript card rather than below it, so the control reads as belonging to
  // the text it reveals. The row carries the full HitTarget itself: RN hit rects are view
  // bounds + hitSlop only, so the 12pt marginTop is NOT tappable and must not be
  // subtracted from the minimum (GOO-439).
  transcriptToggle: { marginTop: Spacing.md, minHeight: HitTarget, justifyContent: 'center' },
  // GOO-438: link-like disclosure label — informational text; accentDeep was
  // 2.82:1 on the light surface, so it reads in accentText.
  transcriptToggleText: {
    fontFamily: FontFamilies.sansBold,
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.accentText,
  },
  statusCard: { padding: Spacing.cardPadding, marginTop: Spacing.lg },
  statusBody: { marginTop: Spacing.xs },
  failedCard: { borderColor: colors.error + '55', borderWidth: 1 },
  track: {
    marginTop: Spacing.md,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  trackFill: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
  retryBtn: {
    marginTop: Spacing.md,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: HitTarget,
    borderRadius: Radius.pill,
    backgroundColor: colors.primary,
  },
  retryError: { marginTop: Spacing.sm },
  deleteError: { marginTop: Spacing.sm },
  deletingLine: { marginTop: Spacing.sm },
  // GOO-437: on-primary ink (white was 2.15:1 on the dark palette's sage primary).
  retryText: { fontFamily: Typography.headline.fontFamily, fontSize: 14, color: colors.textOnPrimary },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  partsLoading: { paddingVertical: Spacing.md },
  partsEmpty: { marginTop: Spacing.xs, alignItems: 'flex-start' },
  emptyAction: { minHeight: HitTarget, justifyContent: 'center' },
  emptyActionText: { fontFamily: Typography.headline.fontFamily, fontSize: 14, color: colors.accentText },
  partList: { gap: Spacing.md },
  partRow: { gap: Spacing.xs, alignItems: 'flex-start' },
  // partRow is full-width (stretched in partList), so capping the tap target at
  // 100% gives the chip a definite width to wrap a long part name against
  // instead of letting it overflow on one line.
  partChipTouch: { maxWidth: '100%' },
  quote: {
    fontFamily: Typography.body.fontFamily,
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
    color: colors.textSecondary,
    paddingLeft: Spacing.xs,
  },
  personRow: { gap: 2 },
  personName: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textPrimary },
  personContext: { fontFamily: Typography.body.fontFamily, fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  });
