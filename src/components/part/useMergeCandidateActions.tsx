import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { useJournalStore } from '../../store/journalStore';
import { captureSession, type SessionScope } from '../../store/sessionScope';
import { isSessionMismatch } from '../../supabase/expectedCaller';
import { confirmDestructive } from '../primitives/confirmDestructive';
import { actionDoneAnnouncement } from '../activity/needsYou/needsYouCopy';
import { mergeFailureText, type MergeCandidateActionsOptions } from './mergeActionOptions';

/** Shared session-safe controls for a disambiguation prompt's merge and dismissal. Every surface
 *  showing the prompt (banners, the Needs you inbox, Settings > Parts) acts through this, and
 *  the store's resolvePrompt drops the row from the one shared `serverPrompts`, so acting in
 *  one place clears it everywhere (GOO-941). The card that acted unmounts, so the outcome is
 *  announced rather than left to a focus change. */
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
      // The Undo alert says "Parts merged" itself; announcing too would compete with it.
      let told = false;
      try {
        told = await options.afterMerge();
      } catch (e) {
        Sentry.captureException(e);
      }
      if (!told) AccessibilityInfo.announceForAccessibility(actionDoneAnnouncement('merge'));
    } catch (e) {
      if (isSessionMismatch(e)) return;
      options.reportMergeFailure(e);
      if (offeredIn.isCurrent()) setError(mergeFailureText(options, e));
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
      AccessibilityInfo.announceForAccessibility(actionDoneAnnouncement('dismissSeparate'));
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
