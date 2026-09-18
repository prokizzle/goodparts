import type { User } from '@supabase/supabase-js';

import { USE_SUPABASE } from '../supabase/config';
import {
  AuthCancelledError,
  currentUser,
  sessionUser,
  nativeSignIn,
  nativeSignOut,
  deleteAccount as authDeleteAccount,
} from '../supabase/auth';

// Account state derived from the live Supabase session. A user is "signed in"
// only when a real (Apple/Google) identity is attached; the anonymous session
// that backs journal data reads as signed-out. All native/Supabase side effects
// live in `../supabase/auth` (excluded from coverage) so the mapping here stays
// pure and testable.

export { AuthCancelledError };

export type AuthProvider = 'google' | 'apple';

export interface Account {
  signedIn: boolean;
  provider: AuthProvider | null;
  name: string | null;
  /** True when getUser() failed — identity is from local session only and may be stale. */
  identityUnknown?: boolean;
}

export const SIGNED_OUT: Account = { signedIn: false, provider: null, name: null };

/** Settings should treat this like signed-out for display but block destructive actions. */
export const ACCOUNT_IDENTITY_UNKNOWN: Account = { ...SIGNED_OUT, identityUnknown: true };

const PROVIDERS: readonly AuthProvider[] = ['google', 'apple'];

function toProvider(v: unknown): AuthProvider | null {
  return typeof v === 'string' && (PROVIDERS as readonly string[]).includes(v)
    ? (v as AuthProvider)
    : null;
}

function readName(user: User): string | null {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  for (const key of ['full_name', 'name']) {
    const value = meta[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** Pure mapping: a Supabase user → the settings-facing account shape. */
export function deriveAccount(user: User | null): Account {
  if (!user || user.is_anonymous) return { ...SIGNED_OUT };
  const identity = user.identities?.find((i) => toProvider(i.provider) !== null);
  const provider = toProvider(identity?.provider) ?? toProvider(user.app_metadata?.provider);
  if (!provider) return { ...SIGNED_OUT };
  return { signedIn: true, provider, name: readName(user) };
}

export async function getAccount(): Promise<Account> {
  if (!USE_SUPABASE) return { ...SIGNED_OUT };
  try {
    return deriveAccount(await currentUser());
  } catch {
    // getUser() can fail offline while a linked session still lives locally.
    // Never map that to signed-out — delete_account uses getSession() and would
    // destroy the permanent account under "no account to delete" copy (GOO-376).
    try {
      return { ...deriveAccount(await sessionUser()), identityUnknown: true };
    } catch {
      return { ...ACCOUNT_IDENTITY_UNKNOWN };
    }
  }
}

/** Block delete when identity could not be verified against the server. */
export function accountDeleteBlockedReason(account: Account): string | null {
  if (account.identityUnknown) {
    return 'We could not verify your account status. Connect to the internet and try again before deleting.';
  }
  return null;
}

export async function signIn(provider: AuthProvider): Promise<Account> {
  if (!USE_SUPABASE) {
    throw new Error('Sign-in requires the Supabase backend');
  }
  return deriveAccount(await nativeSignIn(provider));
}

export async function signOut(): Promise<Account> {
  if (USE_SUPABASE) await nativeSignOut();
  return { ...SIGNED_OUT };
}

/** Thrown by deleteAccount() when the server-side re-check cannot verify
 * identity (e.g. network dropped after the confirm dialog opened). Carries the
 * user-facing reason so the caller can surface it instead of generic failure
 * copy — the same "Cannot delete yet" copy as the pre-dialog check. */
export class AccountDeleteBlockedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'AccountDeleteBlockedError';
  }
}

/** Permanently delete the account + all its data (server-side cascade), then
 * drop to the signed-out (fresh anonymous) state. No-op backend call when
 * Supabase is disabled. */
export async function deleteAccount(): Promise<Account> {
  if (USE_SUPABASE) {
    const blocked = accountDeleteBlockedReason(await getAccount());
    if (blocked) throw new AccountDeleteBlockedError(blocked);
    await authDeleteAccount();
  }
  return { ...SIGNED_OUT };
}
