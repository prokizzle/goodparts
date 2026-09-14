import { useEffect } from 'react';
import { Alert } from 'react-native';
import { useJournalStore } from '../../store/journalStore';

/**
 * Shows the one-shot notice for a deferred merge claim that is gone and no longer retrying.
 *
 * Driven from the store rather than a screen: the failure can land on launch, on resume, or after
 * a sign-in screen has already closed.
 */
export function PendingMergeFailurePresenter() {
  const notice = useJournalStore((state) => state.pendingMergeFailureNotice);
  const dismiss = useJournalStore((state) => state.dismissPendingMergeFailureNotice);

  useEffect(() => {
    if (!notice) return;
    dismiss();
    Alert.alert(notice.title, notice.message);
  }, [dismiss, notice]);

  return null;
}
