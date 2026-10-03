/**
 * The job queue's empty card on the activity screen. With "Needs you" decisions open above it,
 * "All settled" would contradict them and "Back to journal" would invite leaving them, so the
 * card then speaks about jobs only and offers no way out (GOO-941).
 */
export type EmptyQueueAction = 'journal' | 'showAll' | null;

export interface EmptyQueueCopy {
  title: string;
  body: string;
  action: EmptyQueueAction;
}

export function emptyQueueCopy(filteredByStatus: boolean, needsYouCount: number): EmptyQueueCopy {
  if (filteredByStatus) return { title: 'All settled', body: 'Nothing here right now.', action: 'showAll' };
  if (needsYouCount > 0) {
    return { title: 'Nothing processing', body: 'No entries are being processed right now.', action: null };
  }
  return {
    title: 'All settled',
    body: 'Nothing is being processed and no entries have completed today.',
    action: 'journal',
  };
}
