import * as Sentry from '@sentry/react-native';
import type { Session } from '@supabase/supabase-js';

import { supabase } from './config';
import { accessTokenClaims } from './jwtClaims';
import type { BindSite } from './sessionBind';

/** The refresh a 'done' bind owes, until the next store bootstrap starts it. */
let owedRefresh: { minted: Session; site: BindSite } | null = null;

/**
 * Records the refresh a 'done' bind owes, without starting it. A newer one replaces an older one:
 * only the newest minted session can still be live. Never throws.
 */
export function oweBoundSessionRefresh(minted: Session, site: BindSite): void {
  owedRefresh = { minted, site };
}

/**
 * Starts the owed refresh, if any, and returns at once. Called by the store's bootstrap once its
 * auth read, launch bind, claim redemption and load have settled. While `isSignInActive()` (the
 * store passes auth.ts's isNativeSignInActive; this module cannot import auth.ts, which imports it)
 * it starts nothing and keeps the owed refresh for the bootstrap that sign-in runs next, unless the
 * sign-in owes a newer one first. A predicate that throws reads as a sign-in running. Never throws.
 */
export function startOwedBoundSessionRefresh(isSignInActive: () => boolean): void {
  const owed = owedRefresh;
  if (!owed) return;
  if (signInRuns(isSignInActive)) {
    breadcrumb('bind-session refresh deferred: sign-in active', { site: owed.site }, 'info');
    return;
  }
  owedRefresh = null;
  void refreshIfStillLive(owed, isSignInActive);
}

function signInRuns(isSignInActive: () => boolean): boolean {
  try {
    return isSignInActive();
  } catch {
    return true;
  }
}

/**
 * Refresh so the hook stamps the claim, only while the live session is still the minted one and no
 * native sign-in has started since the slot was checked. A sign-in that started in that gap gets the
 * refresh back in the slot for its own re-bootstrap, unless it already owes a newer one.
 */
async function refreshIfStillLive(
  owed: { minted: Session; site: BindSite },
  isSignInActive: () => boolean,
): Promise<void> {
  const { minted, site } = owed;
  try {
    const { data, error } = await supabase.auth.getSession();
    const live = error ? null : data.session;
    if (!live || !isSameSession(live, minted)) {
      breadcrumb('bind-session refresh skipped: session changed', { site }, 'info');
      return;
    }
    if (signInRuns(isSignInActive)) {
      if (!owedRefresh) owedRefresh = owed;
      breadcrumb('bind-session refresh deferred: sign-in active', { site }, 'info');
      return;
    }
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.error) breadcrumb('bind-session refresh failed', { site }, 'warning');
  } catch {
    breadcrumb('bind-session refresh failed', { site }, 'warning');
  }
}

/** Same auth session: by session_id (an auto-refresh rotates the token), else the token itself. */
function isSameSession(a: Session, b: Session): boolean {
  const sessionId = accessTokenClaims(a.access_token)?.sessionId ?? null;
  if (sessionId !== null && sessionId === accessTokenClaims(b.access_token)?.sessionId) return true;
  return a.access_token === b.access_token;
}

function breadcrumb(
  message: string,
  data: Record<string, string | number>,
  level: 'info' | 'warning',
): void {
  Sentry.addBreadcrumb({ category: 'auth', message, level, data });
}
