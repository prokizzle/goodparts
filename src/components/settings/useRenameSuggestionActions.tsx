import { useState } from 'react';
import { AccessibilityInfo, Alert } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { useJournalStore } from '../../store/journalStore';
import { captureSession } from '../../store/sessionScope';
import { isSessionMismatch } from '../../supabase/expectedCaller';
import { offerMergeUndo } from '../part/mergeUndo';
import { DISMISS_FAILED, PART_MERGE_FAILED } from '../part/mergeActionOptions';
import { actionDoneAnnouncement } from '../activity/needsYou/needsYouCopy';
import { RENAME_CONFLICT, RENAME_FAILED, renameCollisionAlert } from './renameCollisionAlert';
import type { RenameSuggestion } from './renamePrompts';
import { isCollectionGrantRequired } from '../../services/collectionGrant';

type Named = { id: string; name: string };

/**
 * Rename / keep-this-name controls for one rename suggestion, shared by Settings > Parts and
 * the Needs you inbox (GOO-941) so both act on the same prompt row the same way. A rename whose
 * name another part holds offers to merge into it. Every write is bound to the account that was
 * current when the action started.
 */
export function useRenameSuggestionActions<P extends Named>(suggestion: RenameSuggestion<P>) {
  const renamePart = useJournalStore((s) => s.renamePart);
  const mergeParts = useJournalStore((s) => s.mergeParts);
  const resolvePrompt = useJournalStore((s) => s.resolvePrompt);
  const getUndoableMerge = useJournalStore((s) => s.getUndoableMerge);
  const undoMerge = useJournalStore((s) => s.undoMerge);
  const [busy, setBusy] = useState<'rename' | 'dismiss' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The last rename (or its merge) was refused for the collection grant (GOO-918).
  const [grantRefused, setGrantRefused] = useState(false);
  const { prompt, part, suggestedName } = suggestion;

  // Retiring the prompt is best-effort cleanup, not part of the rename's success — the worker
  // rewrites the open rename set and every surface drops prompts whose part is gone, so a stale
  // one self-heals. Report the failure so it's not silent.
  const retire = (uid: string | null) =>
    resolvePrompt(prompt.id, 'answered', uid).catch((e) => {
      if (!isSessionMismatch(e)) Sentry.captureException(e);
    });

  const onRename = async () => {
    if (busy) return;
    setBusy('rename');
    setError(null);
    setGrantRefused(false);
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
        await retire(session.uid);
        AccessibilityInfo.announceForAccessibility(actionDoneAnnouncement('rename'));
        setBusy(null);
        return;
      }
      if (!res.collisionPartId) {
        // Collision without a target id shouldn't happen; never report success.
        setError(RENAME_CONFLICT);
        setBusy(null);
        return;
      }
      // `busy` stays set while the alert is open AND while its merge is in flight; every
      // terminal action clears it, so a second tap can't re-enter mid-merge.
      const otherId = res.collisionPartId;
      const runMerge = async () => {
        try {
          if (!session.isCurrent()) return;
          await mergeParts(otherId, part.id, suggestedName, session.uid);
          if (!session.isCurrent()) return;
          await retire(session.uid);
          // The Undo alert says "Parts merged" itself; announce only when it did not show.
          const told = await offerMergeUndo(otherId, { getUndoableMerge, undoMerge });
          if (!told) AccessibilityInfo.announceForAccessibility(actionDoneAnnouncement('merge'));
        } catch (e) {
          // A refusal for the collection grant (GOO-918) sent nothing, and says so.
          if (session.isCurrent() && !isSessionMismatch(e)) {
            setError(isCollectionGrantRequired(e) ? e.message : PART_MERGE_FAILED);
            setGrantRefused(isCollectionGrantRequired(e));
          }
        } finally {
          setBusy(null);
        }
      };
      const alert = renameCollisionAlert({
        partName: part.name,
        suggestedName,
        onCancel: () => setBusy(null),
        onMerge: () => void runMerge(),
      });
      Alert.alert(alert.title, alert.message, alert.buttons, alert.options);
    } catch (e) {
      // A refusal for the collection grant (GOO-918) sent nothing, and says so.
      setError(isCollectionGrantRequired(e) ? e.message : RENAME_FAILED);
      setGrantRefused(isCollectionGrantRequired(e));
      setBusy(null);
    }
  };

  const onDismiss = async () => {
    if (busy) return;
    const session = captureSession(() => useJournalStore.getState().sessionIdentity());
    if (!session.isCurrent()) return;
    setBusy('dismiss');
    setError(null);
    setGrantRefused(false);
    try {
      await resolvePrompt(prompt.id, 'dismissed', session.uid);
      AccessibilityInfo.announceForAccessibility(actionDoneAnnouncement('dismissName'));
    } catch (e) {
      if (isSessionMismatch(e)) return;
      Sentry.captureException(e);
      if (session.isCurrent()) setError(DISMISS_FAILED);
    } finally {
      setBusy(null);
    }
  };

  return { busy, error, grantRefused, onRename, onDismiss };
}
