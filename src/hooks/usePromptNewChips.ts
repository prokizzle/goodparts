import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  initialSeenKeys,
  markSeen,
  newChipIds,
  type NoveltyPrompt,
} from '../components/journal/entryCompletion/promptNovelty';
import { useAppActive } from './useAppActive';
import { useResetOnAccountChange } from './useResetOnAccountChange';

export interface PromptNewChipsInput {
  /** Supabase only: off, nothing is marked. */
  enabled: boolean;
  isFocused: boolean;
  /** The store has applied a load (`loadsApplied > 0`), so the prompts on screen are real ones. */
  loaded: boolean;
  serverPrompts: readonly NoveltyPrompt[];
  accountKey: string | null;
}

/**
 * Server ids of the prompt cards to mark "New" (GOO-911, decision 033): prompts that arrived since
 * Home was last seen, judged by content so a re-inserted prompt is not new. The first focused view
 * after a load seeds every prompt as seen; leaving Home, by another screen or by backgrounding
 * the app on it, marks every prompt then present as seen. Session-scoped; an account change
 * starts over.
 */
export function usePromptNewChips({
  enabled,
  isFocused,
  loaded,
  serverPrompts,
  accountKey,
}: PromptNewChipsInput): ReadonlySet<string> {
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(null);
  const reset = useCallback(() => setSeen(null), []);
  useResetOnAccountChange(accountKey, reset);

  useEffect(() => {
    if (enabled && loaded && isFocused && seen === null) setSeen(initialSeenKeys(serverPrompts));
  }, [enabled, loaded, isFocused, seen, serverPrompts]);

  const prompts = useRef(serverPrompts);
  prompts.current = serverPrompts;
  const appActive = useAppActive();
  const present = isFocused && appActive;
  const wasPresent = useRef(present);
  useEffect(() => {
    const left = wasPresent.current && !present;
    wasPresent.current = present;
    if (left) setSeen((current) => (current === null ? null : markSeen(current, prompts.current)));
  }, [present]);

  return useMemo(() => newChipIds(enabled ? seen : null, serverPrompts), [enabled, seen, serverPrompts]);
}
