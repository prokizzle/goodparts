import type { PendingTranscription } from './pendingTranscriptions';

/**
 * Optimistic pending cards mirror the durable queue but are NOT uid-scoped in the
 * store. When auth rotates, drop every card so {@link resumeTranscriptionForSession}
 * can replay only the current session's jobs — otherwise a prior user's failed take
 * stays visible (and Retry strands the card in 'transcribing' while the worker parks
 * the foreign job).
 */
export function pendingTranscriptionsAfterSessionChange(
  _current: PendingTranscription[],
): PendingTranscription[] {
  return [];
}
