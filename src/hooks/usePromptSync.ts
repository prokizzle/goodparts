import { useEffect } from 'react';
import { useJournalStore } from '../store/journalStore';

/**
 * Keeps `serverPrompts` in sync with the backend in real time. The
 * post-enrichment suggest-prompts stage writes prompt rows AFTER an entry is
 * already `enriched`, so the one-shot reload on pipeline completion misses them
 * (GOO-319). This subscribes while authenticated and reloads the open prompts
 * whenever the prompts table changes. Native/realtime wiring only — excluded
 * from coverage like the other subscription hooks.
 */
export function usePromptSync() {
  const isAuthenticated = useJournalStore((s) => s.isAuthenticated);
  const subscribeServerPrompts = useJournalStore((s) => s.subscribeServerPrompts);
  useEffect(() => {
    if (!isAuthenticated) return;
    return subscribeServerPrompts();
  }, [isAuthenticated, subscribeServerPrompts]);
}
