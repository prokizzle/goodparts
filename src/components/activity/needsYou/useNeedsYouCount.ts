import { useMemo } from 'react';
import { useJournalStore } from '../../../store/journalStore';
import { selectNeedsYou } from './needsYouItems';

/** The number of "Needs you" cards the activity screen shows (GOO-941): the top bar's badge,
 *  the banners' "View all N" and the screen's queue copy all count the same set. */
export function useNeedsYouCount(): number {
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  return useMemo(() => selectNeedsYou(serverPrompts, parts, mentions).count, [serverPrompts, parts, mentions]);
}
