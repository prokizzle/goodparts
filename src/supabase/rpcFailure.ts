/**
 * The failure categories every account-scoped RPC shares. Feature adapters add only their
 * server-specific failures, so a session change or a schema rollout cannot be classified
 * differently across privacy controls.
 */
import { isSessionMismatch } from './expectedCaller';
import { isMissingRpcError } from './schemaErrors';
import { NoSupabaseSessionError } from './sessionRead';
import { withoutPostgrestDetail } from '../utils/errors';

export type CommonRpcFailure = 'unavailable' | 'session_changed' | 'no_session';

const NOT_AUTHENTICATED = 'not_authenticated';

/** Returns the server message without PostgREST diagnostics, or null when there is none. */
export function rpcServerMessage(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' ? withoutPostgrestDetail(message) : null;
}

/**
 * Maps failures that have the same meaning for every account-scoped RPC. Callers provide the
 * server-owned account-transition messages they recognize; all other domain failures stay local.
 */
export function commonRpcFailure(
  error: unknown,
  sessionChangeMessages: readonly string[],
): CommonRpcFailure | null {
  if (error instanceof NoSupabaseSessionError) return 'no_session';
  if (isMissingRpcError(error)) return 'unavailable';
  if (isSessionMismatch(error)) return 'session_changed';
  const message = rpcServerMessage(error);
  if (message === NOT_AUTHENTICATED) return 'no_session';
  if (message !== null && sessionChangeMessages.includes(message)) return 'session_changed';
  return null;
}
