import { useState } from 'react';
import * as Sentry from '@sentry/react-native';
import { useJournalStore } from '../../store/journalStore';
import { captureSession, type SessionScope } from '../../store/sessionScope';
import { isSessionMismatch } from '../../supabase/expectedCaller';
import { confirmDestructive } from '../primitives/confirmDestructive';

interface MergeCandidateActionsOptions {
  promptId: string;
  confirmTitle: string;
  confirmMessage: string;
  merge: (expectedUid: string | null) => Promise<void>;
  afterMerge: () => void | Promise<void>;
  mergeFailedMessage: string;
  dismissFailedMessage: string;
  reportMergeFailure: (error: unknown) => void;
  reportDismissFailure: (error: unknown) => void;
}

/** Shared session-safe controls for a disambiguation prompt's merge and dismissal. */
export function useMergeCandidateActions(options: MergeCandidateActionsOptions | null) {
  const resolvePrompt = useJournalStore((s) => s.resolvePrompt);
  const [busy, setBusy] = useState<'merge' | 'dismiss' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runMerge = async (offeredIn: SessionScope) => {
    if (!options || !offeredIn.isCurrent()) return;
    setBusy('merge');
    setError(null);
    try {
      await options.merge(offeredIn.uid);
      if (!offeredIn.isCurrent()) return;
      // Retiring the prompt is best-effort cleanup, not part of the merge's success.
      await resolvePrompt(options.promptId, 'answered', offeredIn.uid).catch((e) => {
        if (!isSessionMismatch(e)) Sentry.captureException(e);
      });
      if (!offeredIn.isCurrent()) return;
      try {
        await options.afterMerge();
      } catch (e) {
        Sentry.captureException(e);
      }
    } catch (e) {
      if (isSessionMismatch(e)) return;
      options.reportMergeFailure(e);
      if (offeredIn.isCurrent()) setError(options.mergeFailedMessage);
    } finally {
      setBusy(null);
    }
  };

  const onMerge = () => {
    if (!options || busy) return;
    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
    confirmDestructive({
      title: options.confirmTitle,
      message: options.confirmMessage,
      confirmLabel: 'Merge',
      onConfirm: () => void runMerge(offeredIn),
    });
  };

  const onDismiss = async () => {
    if (!options || busy) return;
    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
    if (!offeredIn.isCurrent()) return;
    setBusy('dismiss');
    setError(null);
    try {
      await resolvePrompt(options.promptId, 'dismissed', offeredIn.uid);
    } catch (e) {
      if (isSessionMismatch(e)) return;
      options.reportDismissFailure(e);
      if (offeredIn.isCurrent()) setError(options.dismissFailedMessage);
    } finally {
      setBusy(null);
    }
  };

  return { busy, error, onMerge, onDismiss };
}
