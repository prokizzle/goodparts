import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { Spacing } from '../src/design-tokens/spacing';
import { useJournalStore } from '../src/store/journalStore';
import { importJournalEntries, loadJournalImportState, type JournalImportState } from '../src/supabase/journalImports';
import { confirmPartSuggestion, dismissPartSuggestion, dismissPartSuggestionRun } from '../src/supabase/partSuggestions';
import type { PartSuggestion } from '../src/supabase/journalImportMapper';
import { CollectionGrantRequiredError, requireCollectionGrant } from '../src/services/collectionGrant';
import { useCollectionGrantStatus } from '../src/hooks/useCollectionGrantStatus';
import { CONSENT_WITHDRAWN_MESSAGE } from '../src/services/consentGate';
import { pickJournalExport } from '../src/services/journalImport/pickJournalExport';
import { prepareJournalImport, type ImportSource } from '../src/services/journalImport/prepareJournalImport';
import { reviewJournalImport } from '../src/services/journalImport/importReview';
import { submitJournalImport } from '../src/services/journalImport/submitJournalImport';
import { mintImportClientKey } from '../src/services/journalImport/importClientKey';
import { importProgress, IMPORT_STAGGER_MS } from '../src/services/journalImport/importProgress';
import type { ImportRefusal } from '../src/services/journalImport/importRefusal';
import type { JournalParseResult } from '../src/services/journalImport/journalImportTypes';
import { initialVisitAccountEpoch, nextVisitAccountEpoch } from '../src/components/visit/visitAccountEpoch';
import { VisitBack, VisitNotice } from '../src/components/visit/VisitNotice';
import { ImportChooseStep } from '../src/components/journalImport/ImportChooseStep';
import { ImportReviewStep } from '../src/components/journalImport/ImportReviewStep';
import { ImportProgressStep } from '../src/components/journalImport/ImportProgressStep';
import { partSuggestionVerdictError, type PartSuggestionVerdictError } from '../src/components/journalImport/partSuggestionVerdict';
import { IMPORT_COPY, importRefusalText, type ImportProblem } from '../src/components/journalImport/journalImportCopy';

type Stage =
  | { kind: 'loading' }
  | { kind: 'load_failed' }
  | { kind: 'choose'; problem: ImportProblem | null; reading: boolean }
  | { kind: 'review'; parse: JournalParseResult; leftOut: ReadonlySet<number> }
  | { kind: 'imported'; state: JournalImportState };

const CHOOSE: Stage = { kind: 'choose', problem: null, reading: false };

/**
 * Bring in past writing (GOO-784, GOO-621): pick an export or paste, review everything that would
 * be sent, confirm, then watch it drain and keep or let go of the parts suggested from it.
 *
 * Nothing leaves the phone before the person confirms, and not even then without the collection
 * grant (GOO-918, services/collectionGrant.ts): until the grant reads 'granted' the
 * parsed import stays on the phone under an inline note, never a modal, and requireCollectionGrant
 * runs again right before import_entries as a backstop. A uid switch
 * starts the screen again, as the Visit does, so a client key minted for one account is never
 * sent for another. Nothing here shares, exports or links the imported writing anywhere.
 */
/**
 * What a refused keep or let-go says on its card; a stale suggestion just leaves the list. A keep
 * refused for a missing grant names the switch (GOO-918's own refusal copy), because trying again
 * cannot work until collection is turned back on; 'Try again' is kept for a grant that could not be
 * checked.
 */
const VERDICT_MESSAGE: Readonly<Record<PartSuggestionVerdictError, string | null>> = {
  name: IMPORT_COPY.nameRefused,
  stale: null,
  evidence_gone: IMPORT_COPY.evidenceGone,
  withdrawn: CONSENT_WITHDRAWN_MESSAGE,
  grant: IMPORT_COPY.grantRefused,
  grant_missing: new CollectionGrantRequiredError('missing').message,
  failed: IMPORT_COPY.verdictFailed,
};

export default function ImportRoute() {
  const uid = useJournalStore((s) => s.uid);
  const [account, setAccount] = useState(() => initialVisitAccountEpoch(uid));
  const next = nextVisitAccountEpoch(account, uid);
  if (next !== account) setAccount(next);
  return <ImportScreen key={`import#${next.restarts}`} />;
}

function ImportScreen() {
  const router = useRouter();
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/journal');
  };
  return <ImportSession onLeave={leave} />;
}

function ImportSession({ onLeave }: { onLeave: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const uid = useJournalStore((s) => s.uid);
  const parts = useJournalStore((s) => s.parts);
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });
  const grant = useCollectionGrantStatus();
  // The backstop refused at Confirm; said until the next Confirm (GOO-918).
  const [grantRefused, setGrantRefused] = useState(false);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<ImportRefusal | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [letAllGoFailed, setLetAllGoFailed] = useState(false);
  // Minted on the first confirm of a review and reused by its retries (decision 017).
  const clientKey = useRef<string | null>(null);
  // Synchronous, so a second tap before the sending state renders cannot send twice.
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async (fallback: Stage) => {
    try {
      const state = await loadJournalImportState();
      if (!mounted.current) return;
      setStage(state.entries.length > 0 ? { kind: 'imported', state } : fallback);
    } catch (error) {
      Sentry.captureException(error, { tags: { flow: 'journal_import.load' } });
      if (mounted.current) setStage((current) => (current.kind === 'imported' ? current : { kind: 'load_failed' }));
    }
  }, []);
  useEffect(() => {
    void load(CHOOSE);
  }, [load]);

  const review = useMemo(
    () => (stage.kind === 'review' ? reviewJournalImport(stage.parse, { leftOut: stage.leftOut }) : null),
    [stage],
  );

  const prepare = (source: ImportSource) => {
    const prepared = prepareJournalImport(source, { nowMs: Date.now(), utcOffsetMinutes: -new Date().getTimezoneOffset() });
    clientKey.current = null;
    setRefusal(null);
    setGrantRefused(false);
    setStage(prepared.kind === 'archive' ? { kind: 'choose', problem: 'archive', reading: false } : { kind: 'review', parse: prepared.parse, leftOut: new Set() });
  };

  const pickFile = async () => {
    setStage({ kind: 'choose', problem: null, reading: true });
    const picked = await pickJournalExport();
    if (!mounted.current) return;
    if (picked.kind === 'picked') prepare(picked);
    else if (picked.kind === 'canceled') setStage(CHOOSE);
    else setStage({ kind: 'choose', problem: picked.kind === 'too_big' ? 'file_too_big' : 'file_unreadable', reading: false });
  };

  // Stable (goodparts-bs5, PERF-11), so the review's memoized rows skip a tap that did not move
  // them. Rows exist only on the review stage, the one stage the update changes.
  const toggleEntry = useCallback((sourceIndex: number) => {
    // A different payload is a different import: the next confirm mints a new key.
    clientKey.current = null;
    setRefusal(null);
    setStage((current) => {
      if (current.kind !== 'review') return current;
      const leftOut = new Set(current.leftOut);
      if (leftOut.has(sourceIndex)) leftOut.delete(sourceIndex);
      else leftOut.add(sourceIndex);
      return { ...current, leftOut };
    });
  }, []);

  const confirm = async () => {
    if (busy.current || review?.kind !== 'ready' || !uid) return;
    busy.current = true;
    setSending(true);
    setRefusal(null);
    setGrantRefused(false);
    clientKey.current ??= mintImportClientKey(Date.now());
    const outcome = await submitJournalImport(
      { uid, review, clientKey: clientKey.current },
      { requireGrant: requireCollectionGrant, importEntries: importJournalEntries },
    );
    busy.current = false;
    if (!mounted.current) return;
    setSending(false);
    if (outcome.kind === 'consent_required') {
      // The backstop said no: say so, and show the note for what the gate reads now. The line
      // stays even when that read comes back 'granted', so Confirm never just silently resets.
      setGrantRefused(true);
      await grant.refresh();
      return;
    }
    if (outcome.kind === 'admitted') {
      void useJournalStore.getState().loadAll();
      await load(CHOOSE);
      return;
    }
    if (outcome.refusal.report) Sentry.captureException(outcome.error, { tags: { flow: 'journal_import.submit' } });
    setRefusal(outcome.refusal);
    // The account already has its import: show it rather than the refused review.
    if (outcome.refusal.kind === 'already_imported') await load(stage);
  };

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load(CHOOSE);
    if (mounted.current) setRefreshing(false);
  }, [load]);

  const progress = stage.kind === 'imported' ? importProgress({ entries: stage.state.entries, run: stage.state.run, keptCount: stage.state.keptCount, nowMs: Date.now() }) : null;
  const draining = progress !== null && (!progress.entriesDone || progress.stillReading);
  // Imports send no pushes (decision 017), so the screen looks again while the drain runs.
  useEffect(() => {
    if (!draining) return undefined;
    const timer = setInterval(() => void load(CHOOSE), IMPORT_STAGGER_MS);
    return () => clearInterval(timer);
  }, [draining, load]);

  const verdict = async (suggestion: PartSuggestion, act: () => Promise<unknown>, keptPart: boolean) => {
    setBusyId(suggestion.id);
    setErrors(({ [suggestion.id]: _cleared, ...rest }) => rest);
    try {
      await act();
      if (keptPart) void useJournalStore.getState().loadAll();
    } catch (error) {
      const kind = partSuggestionVerdictError(error);
      if (kind === 'failed') Sentry.captureException(error, { tags: { flow: 'journal_import.suggestion' } });
      const message = VERDICT_MESSAGE[kind];
      if (message && mounted.current) setErrors((current) => ({ ...current, [suggestion.id]: message }));
    }
    if (!mounted.current) return;
    setBusyId(null);
    await load(CHOOSE);
  };

  // A keep may carry a typed name, so it passes the same gate as the store's part renames
  // (GOO-918) before confirm_part_suggestion; the server refuses only a withdrawal.
  const keep = async (suggestion: PartSuggestion, name: string | undefined) => {
    await requireCollectionGrant(uid);
    return confirmPartSuggestion(suggestion.id, name);
  };

  const dismissAll = async () => {
    if (stage.kind !== 'imported' || !stage.state.run) return;
    const { runId } = stage.state.run;
    setBusyId(runId);
    setLetAllGoFailed(false);
    try {
      await dismissPartSuggestionRun(runId);
    } catch (error) {
      Sentry.captureException(error, { tags: { flow: 'journal_import.suggestion' } });
      if (mounted.current) setLetAllGoFailed(true);
    }
    if (!mounted.current) return;
    setBusyId(null);
    await load(CHOOSE);
  };

  const partNames = useMemo(() => Object.fromEntries(parts.map((p) => [p.id, p.name])), [parts]);

  if (stage.kind === 'loading') return <VisitNotice body={{ kind: 'loading' }} onBack={onLeave} />;
  if (stage.kind === 'load_failed') {
    return <VisitNotice body={{ kind: 'error', message: IMPORT_COPY.loadFailed, onRetry: () => void load(CHOOSE) }} onBack={onLeave} />;
  }

  // `padding`: under Android edge-to-edge the window no longer resizes for the keyboard (GOO-493).
  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: colors.background }]} behavior="padding">
      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.xxxl }]}
      >
        <VisitBack onPress={onLeave} />
        {stage.kind === 'choose' ? (
          <ImportChooseStep
            problem={stage.problem}
            reading={stage.reading}
            onPickFile={() => void pickFile()}
            onPreviewPaste={(text) => prepare({ content: text })}
          />
        ) : stage.kind === 'review' && review ? (
          <ImportReviewStep
            review={review}
            grantStatus={grant.status}
            onGranted={() => void grant.refresh()}
            sending={sending}
            refusalMessage={refusal ? importRefusalText(refusal) : grantRefused ? IMPORT_COPY.grantRefused : null}
            onRetry={refusal?.retryable ? () => void confirm() : undefined}
            onToggleEntry={toggleEntry}
            onConfirm={() => void confirm()}
            onStartOver={() => {
              clientKey.current = null;
              setRefusal(null);
              setGrantRefused(false);
              setStage(CHOOSE);
            }}
          />
        ) : stage.kind === 'imported' && progress ? (
          <ImportProgressStep
            progress={progress}
            suggestions={stage.state.suggestions}
            partNames={partNames}
            busyId={busyId}
            errors={errors}
            letAllGoError={letAllGoFailed ? IMPORT_COPY.suggestionsFailed : null}
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            onKeep={(s, name) => void verdict(s, () => keep(s, name), true)}
            onDismiss={(s) => void verdict(s, () => dismissPartSuggestion(s.id), false)}
            onDismissAll={() => void dismissAll()}
          />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenHorizontal },
});
