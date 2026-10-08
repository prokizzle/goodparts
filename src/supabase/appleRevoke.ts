/**
 * Revoking Sign in with Apple when an account is deleted (GOO-837).
 *
 * Apple's guideline 5.1.1(v) expects an app that offers Sign in with Apple to revoke the user's
 * Apple tokens when the account is deleted, so the app disappears from "Apps Using Apple ID".
 * Revoking needs a fresh authorization code from the native sheet and a client secret signed with
 * the app's .p8 key, which only the server holds; the `apple-revoke` edge function does the
 * exchange and the revoke, and checks the code belongs to the Apple ID on the caller's account.
 *
 * The authorization code is a credential: it goes to the function and nowhere else, never into a
 * log or a Sentry event.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Sentry from '@sentry/react-native';

import { supabase } from './config';
import { AuthCancelledError } from './nativeIdentityTokens';

/** The bundle id the GoodParts app signs in with; the function's client registry is keyed on it. */
export const GOODPARTS_APPLE_CLIENT_ID = 'com.feelingmindful.goodparts';
export const APPLE_REVOKE_FUNCTION = 'apple-revoke';

/** `mismatch`: the code came from a different Apple ID. `unavailable`: anything else. */
export type AppleRevokeFailure = 'mismatch' | 'unavailable';

export class AppleRevokeError extends Error {
  constructor(readonly reason: AppleRevokeFailure) {
    super(`Apple revoke failed: ${reason}`);
    this.name = 'AppleRevokeError';
  }
}

function isAppleCancel(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'ERR_REQUEST_CANCELED';
}

/** A fresh authorization code from the native Apple sheet. No scopes: only the code is needed. */
export async function appleAuthorizationCode(): Promise<string> {
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({ requestedScopes: [] });
  } catch (e) {
    if (isAppleCancel(e)) throw new AuthCancelledError();
    throw e;
  }
  if (!credential.authorizationCode) throw new Error('Apple returned no authorization code');
  return credential.authorizationCode;
}

interface HttpFailure {
  status: number;
  code: string | null;
}

/** A FunctionsHttpError's status and `{error}` code; null for a transport failure. Duck-typed. */
async function httpFailure(error: unknown): Promise<HttpFailure | null> {
  const context = error instanceof Error && error.name === 'FunctionsHttpError'
    ? (error as Error & { context?: { status?: unknown; json?: () => Promise<unknown> } }).context
    : undefined;
  if (typeof context?.status !== 'number') return null;
  let body: unknown;
  try {
    body = await context.json!();
  } catch {
    return { status: context.status, code: null };
  }
  const code = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined;
  return { status: context.status, code: typeof code === 'string' ? code : null };
}

function failureReason(failure: HttpFailure | null): AppleRevokeFailure {
  return failure?.status === 403 && failure.code === 'apple_account_mismatch' ? 'mismatch' : 'unavailable';
}

async function revokeFailed(error: unknown): Promise<AppleRevokeError> {
  const failure = await httpFailure(error);
  const reason = failureReason(failure);
  Sentry.captureMessage('apple_revoke_failed', {
    level: 'warning',
    tags: { reason, status: failure ? String(failure.status) : 'none' },
  });
  return new AppleRevokeError(reason);
}

/**
 * Ask Apple for a fresh code, then have the server revoke this app's Apple tokens with it.
 * A cancelled sheet rethrows AuthCancelledError; every other failure is an AppleRevokeError.
 */
export async function revokeAppleSignIn(): Promise<void> {
  let code: string;
  try {
    code = await appleAuthorizationCode();
  } catch (e) {
    if (e instanceof AuthCancelledError) throw e;
    throw await revokeFailed(e);
  }
  let error: unknown;
  try {
    ({ error } = await supabase.functions.invoke(APPLE_REVOKE_FUNCTION, {
      body: { client_id: GOODPARTS_APPLE_CLIENT_ID, authorization_code: code },
    }));
  } catch (e) {
    error = e;
  }
  if (error) throw await revokeFailed(error);
}
