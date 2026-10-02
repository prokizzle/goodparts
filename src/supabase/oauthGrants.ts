/**
 * The app's two Supabase Auth calls for Settings' ChatGPT connection (GOO-901): list the account's
 * OAuth grants and revoke one. Both go to Auth's user-facing endpoints
 * (`GET`/`DELETE /auth/v1/user/oauth/grants`) with the person's own session, so only the account
 * holder can make them; a revoke marks the consent revoked, deletes that client's sessions and
 * invalidates their refresh tokens in one step.
 *
 * Neither call can carry the expected-caller header (they are not PostgREST), so the caller checks
 * {@link sessionUid} against the account it means right before each revoke.
 *
 * Kept out of the journal barrel: these are Auth calls, not data RPCs. Parsing and classification
 * are pure, in services/chatgptConnectionState.ts.
 */
import { supabase, requireSupabaseSession } from './config';
import {
  classifyGrantError,
  parseGrants,
  type ChatGptGrant,
  type GrantFailure,
} from '../services/chatgptConnectionState';

/** A failed grant call, with why ({@link GrantFailure}). */
export type OAuthGrantError = Error & { readonly grantFailure: GrantFailure };

function grantError(error: { message: string }): OAuthGrantError {
  return Object.assign(new Error(error.message), { grantFailure: classifyGrantError(error) });
}

const FAILURES: ReadonlySet<unknown> = new Set<GrantFailure>(['no_grant', 'feature_disabled', 'session', 'transient']);

/** Why a thrown value failed a grant call: its classification, or `transient` for anything else. */
export function grantFailureOf(error: unknown): GrantFailure {
  if (typeof error !== 'object' || error === null) return 'transient';
  const failure = (error as { grantFailure?: unknown }).grantFailure;
  return FAILURES.has(failure) ? (failure as GrantFailure) : 'transient';
}

/** The uid of the session the next call will carry. Never creates a session. */
export function sessionUid(): Promise<string> {
  return requireSupabaseSession();
}

/** The session's active OAuth grants. An OAuth server that is off has none. */
export async function listOAuthGrants(): Promise<ChatGptGrant[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase.auth.oauth.listGrants();
  if (error) {
    if (classifyGrantError(error) === 'feature_disabled') return [];
    throw grantError(error);
  }
  return parseGrants(data);
}

/** Revokes the session's grant for `clientId`. A grant already gone is done, not a failure. */
export async function revokeOAuthGrant(clientId: string): Promise<'revoked' | 'no_grant'> {
  await requireSupabaseSession();
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
  if (!error) return 'revoked';
  const failure = classifyGrantError(error);
  if (failure === 'no_grant' || failure === 'feature_disabled') return 'no_grant';
  throw grantError(error);
}
