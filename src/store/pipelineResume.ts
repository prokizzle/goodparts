/**
 * When a live Supabase pipeline watcher re-reads its entry on a return to the foreground
 * (GOO-541).
 *
 * The watcher seeds the status once and then relies on Realtime. While the app is suspended
 * that can fail silently: `postgres_changes` does not replay events missed while the socket
 * was down, and a socket that died during suspension is only noticed at the next missed
 * heartbeat (realtime-js sends one every 25 s). An entry that finished while the app was away
 * kept its processing card for about half a minute after the user came back.
 *
 * The decision is pure and covered; `pipelineWatcher.ts`, which is outside the coverage gate,
 * only wires it to AppState.
 */
import type { AppStateStatus } from 'react-native';

export interface WatcherResumeState {
  cancelled: boolean;
  /** The entry reached a terminal status, or the watcher stopped looking for it. */
  done: boolean;
  sessionCurrent: boolean;
  /** A resume re-read is already in flight. */
  rereading: boolean;
}

/**
 * Any state other than `active`, then `active`. iOS passes through `inactive` for the app
 * switcher and Control Center, where a re-read is cheap; Android goes straight from
 * `background`.
 */
export function isReturnToForeground(prev: AppStateStatus, next: AppStateStatus): boolean {
  return prev !== 'active' && next === 'active';
}

export function shouldRereadOnResume(
  prev: AppStateStatus,
  next: AppStateStatus,
  state: WatcherResumeState,
): boolean {
  if (!isReturnToForeground(prev, next)) return false;
  return !state.cancelled && !state.done && state.sessionCurrent && !state.rereading;
}
