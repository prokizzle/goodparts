import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import {
  GoogleSignin,
  isSuccessResponse,
  isErrorWithCode,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import type { Session, User } from '@supabase/supabase-js';

import { secureSessionStorage } from './secureStorage';
import * as Sentry from '@sentry/react-native';

import { supabase } from './config';
import { toError } from '../utils/errors';
import {
  AnonymousDataMergeDeferredError,
  AnonymousDataWouldBeLostError,
  shouldBlockExistingAccountSignIn,
} from '../services/anonymousDataGuard';
import { pendingTakeCount } from '../services/recording';
import { claimAnonymousData, createMergeClaim } from './journal';

// Native (id-token) auth integration. This is device-only, side-effecting glue —
// it acquires an Apple/Google id token, then converts the CURRENT anonymous
// Supabase user *in place* via linkIdentity (same uid → journal data preserved),
// falling back to signInWithIdToken when the identity already belongs to an
// account (returning user / fresh install) AND the anonymous session has nothing
// to strand. Excluded from unit coverage; the testable decisions live in
// `services/accountAuth.ts` and `services/anonymousDataGuard.ts`.

export type NativeProvider = 'apple' | 'google';

/** The user dismissed the native sheet. Callers treat this as a silent no-op. */
export class AuthCancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'AuthCancelledError';
  }
}

// webClientId is the OAuth *audience* Supabase validates the Google id_token
// against; iosClientId scopes the native flow. Both come from the Google console.
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

let googleConfigured = false;
function configureGoogle(): void {
  if (googleConfigured) return;
  // Fail fast with a clear message rather than letting GoogleSignin.configure run
  // with an undefined value and surface as an opaque native sign-in error.
  // webClientId is the id_token audience (both platforms); iosClientId is only
  // required for the native iOS flow.
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new Error('Google sign-in is not configured: set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.');
  }
  if (Platform.OS === 'ios' && !GOOGLE_IOS_CLIENT_ID) {
    throw new Error('Google sign-in on iOS requires EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID.');
  }
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    iosClientId: GOOGLE_IOS_CLIENT_ID,
  });
  googleConfigured = true;
}

interface NativeToken {
  token: string;
  accessToken?: string;
  fullName: string | null;
}

function isAppleCancel(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { code?: string }).code === 'ERR_REQUEST_CANCELED'
  );
}

async function appleToken(): Promise<NativeToken> {
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
  } catch (e) {
    if (isAppleCancel(e)) throw new AuthCancelledError();
    throw e;
  }
  if (!credential.identityToken) throw new Error('Apple sign-in returned no identity token');
  // Apple only sends the name on the very first authorization.
  const parts = [credential.fullName?.givenName, credential.fullName?.familyName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return { token: credential.identityToken, fullName: parts || null };
}

async function googleToken(): Promise<NativeToken> {
  configureGoogle();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: false });
  let response: Awaited<ReturnType<typeof GoogleSignin.signIn>>;
  try {
    response = await GoogleSignin.signIn();
  } catch (e) {
    if (isErrorWithCode(e) && e.code === statusCodes.SIGN_IN_CANCELLED) {
      throw new AuthCancelledError();
    }
    throw e;
  }
  if (!isSuccessResponse(response)) throw new AuthCancelledError();
  const idToken = response.data.idToken;
  if (!idToken) throw new Error('Google sign-in returned no id token');
  // access_token strengthens the link call; best-effort (not fatal if missing).
  let accessToken: string | undefined;
  try {
    accessToken = (await GoogleSignin.getTokens()).accessToken;
  } catch {
    accessToken = undefined;
  }
  return { token: idToken, accessToken, fullName: response.data.user.name ?? null };
}

/**
 * Where an unredeemed merge claim waits.
 *
 * Persisted BEFORE the session switch and cleared only once the merge has actually
 * happened, so the window where the user is signed in but their journal has not
 * moved is recoverable rather than silent. The claim is single-use and short-lived
 * server-side, so a stale token is inert rather than dangerous.
 */
const MERGE_CLAIM_KEY = 'goodparts.pendingMergeClaim';

/**
 * Redeem a claim and clear it. Returns whether the journal actually moved.
 *
 * Never throws: by the time this runs the session has already switched, so a
 * failure here is not a failed sign-in — it is a signed-in user whose entries have
 * not arrived. The token is deliberately LEFT in storage on failure so
 * {@link redeemPendingMergeClaim} can finish the job later.
 */
async function redeemMergeClaim(claimToken: string): Promise<boolean> {
  try {
    await claimAnonymousData(claimToken);
  } catch (e) {
    Sentry.captureException(toError(e), { tags: { flow: 'claimAnonymousData' } });
    return false;
  }
  // The merge HAS happened by here. Clearing the key is housekeeping, so a storage
  // failure must not turn a successful merge into a reported one — the retry path
  // treats an already-consumed claim as spent anyway.
  await clearMergeClaim();
  return true;
}

/**
 * Best-effort removal of the stored claim. The caller has already decided; a claim left
 * behind is spent anyway and the redeem path treats it as such.
 *
 * No try/catch: `secureSessionStorage.removeItem` cannot reject — it guards its own
 * SecureStore and AsyncStorage calls and reports failures to Sentry itself. Wrapping it
 * here would be dead code claiming to handle something that never arrives.
 */
async function clearMergeClaim(): Promise<void> {
  await secureSessionStorage.removeItem(MERGE_CLAIM_KEY);
}

/**
 * Finish a merge that did not complete at sign-in time.
 *
 * Called on launch once a session exists. A claim survives a crash, a killed app or
 * a dropped connection between switching sessions and redeeming, and this is what
 * closes that window. A token whose claim has expired or was already consumed
 * simply fails and is dropped — retrying it forever would be noise, and the
 * anonymous account it named is either already merged or now unreachable either way.
 */
export async function redeemPendingMergeClaim(): Promise<boolean> {
  let claimToken: string | null = null;
  try {
    claimToken = await secureSessionStorage.getItem(MERGE_CLAIM_KEY);
  } catch {
    return false;
  }
  if (!claimToken) return false;

  try {
    await claimAnonymousData(claimToken);
  } catch (e) {
    // Three ways a claim is spent rather than merely failing, and all of them mean
    // stop carrying it: it expired or was already consumed (claim_not_found), its
    // account is no longer anonymous (not_anonymous), or the session never switched
    // so we are still the account that minted it (cannot_claim_self — the sign-in
    // that stored this token failed). Retrying any of those forever would report the
    // same error on every launch until the TTL ran out.
    const message = toError(e).message;
    if (
      message.includes('claim_not_found') ||
      message.includes('not_anonymous') ||
      message.includes('cannot_claim_self')
    ) {
      await clearMergeClaim();
      return false;
    }
    Sentry.captureException(toError(e), { tags: { flow: 'redeemPendingMergeClaim' } });
    return false;
  }
  await clearMergeClaim();
  return true;
}

function isIdentityAlreadyLinked(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, message } = error as { code?: string; message?: string };
  return (
    code === 'identity_already_exists' ||
    (typeof message === 'string' && /already.*(linked|registered|exist)/i.test(message))
  );
}

/**
 * Count the entries the CURRENT session owns. Returns null when the count cannot
 * be read, which the guard treats as "assume there is something to lose".
 *
 * `head: true` fetches no rows — this asks how much is at stake, and has no
 * business reading the user's journal to find out.
 */
async function currentSessionEntryCount(): Promise<number | null> {
  try {
    const { count, error } = await supabase
      .from('entries')
      .select('id', { count: 'exact', head: true });
    if (error) return null;
    return typeof count === 'number' ? count : null;
  } catch {
    return null;
  }
}

/**
 * Convert the current anonymous user to a permanent one via a native id token.
 * linkIdentity keeps the same uid, so data is preserved in place.
 *
 * If the identity is already attached to an account, linking fails and the only
 * way to honour the sign-in is to authenticate as that OTHER uid — which strands
 * everything the anonymous uid owns, because no future session carries that uid
 * again. This used to proceed on the assumption that "the local anon user on this
 * fresh install is empty"; it is not, whenever the user journaled before signing
 * in, and doing it anyway silently destroyed their entries (GOO-354).
 *
 * So that branch now refuses when there is anything to strand. Merging the two
 * accounts is the real fix and is a feature of its own; until it lands, stopping
 * is the only behaviour that cannot lose a journal.
 */
export async function nativeSignIn(provider: NativeProvider): Promise<User | null> {
  const { token, accessToken, fullName } =
    provider === 'apple' ? await appleToken() : await googleToken();

  // The published TS types only describe linkIdentity's OAuth-web shape, but the
  // runtime also accepts a native id token (`token`/`access_token`) to link in
  // place. Cast to reach that overload without loosening the rest of the client.
  const linkCredentials = {
    provider,
    token,
    ...(accessToken ? { access_token: accessToken } : {}),
  } as unknown as Parameters<typeof supabase.auth.linkIdentity>[0];

  let user: User | null = null;
  const { data: linkData, error: linkError } = await supabase.auth.linkIdentity(linkCredentials);
  if (linkError) {
    if (!isIdentityAlreadyLinked(linkError)) throw linkError;
    // Already a real account. Authenticating as it abandons this uid, so check
    // what that would cost BEFORE switching sessions — afterwards the anonymous
    // rows are already unreachable and the count would read as the other
    // account's.
    const strandedCount = await currentSessionEntryCount();
    // Queued takes are counted too: they have no entry row yet, so the query above
    // cannot see them, and they are the MORE fragile half — a WAV on disk whose job
    // stops being drainable the moment the uid changes.
    const strandedTakes = await pendingTakeCount();

    // A claim must be minted NOW, while the session is still anonymous: it is the
    // only moment we can prove we hold this account, and `create_merge_claim`
    // refuses any non-anonymous caller. It is also persisted before the switch, so
    // a crash between switching and redeeming leaves a token to finish with rather
    // than an orphaned account.
    let claimToken: string | null = null;
    if (shouldBlockExistingAccountSignIn(strandedCount, strandedTakes)) {
      try {
        claimToken = await createMergeClaim();
        await secureSessionStorage.setItem(MERGE_CLAIM_KEY, claimToken);
        // Read back rather than trust the write. secureSessionStorage never throws —
        // it degrades to AsyncStorage and reports, because it sits under sign-in and
        // an adapter that throws is an app that cannot authenticate. That guarantee
        // is right for the session and wrong here: this is the one caller whose
        // SAFETY decision depends on the write having happened, and a swallowed
        // failure would let sign-in proceed with no claim and strand the journal —
        // the exact loss GOO-354 exists to prevent. So confirm it directly.
        if ((await secureSessionStorage.getItem(MERGE_CLAIM_KEY)) !== claimToken) {
          throw new Error('merge claim was not persisted');
        }
      } catch (e) {
        // Without a stored claim there is no way to carry the journal across, so fall
        // back to the old behaviour: refuse, rather than sign in and strand it.
        Sentry.captureException(toError(e), { tags: { flow: 'createMergeClaim' } });
        throw new AnonymousDataWouldBeLostError(strandedCount, strandedTakes);
      }
    }

    const { data, error } = await supabase.auth.signInWithIdToken({
      provider,
      token,
      access_token: accessToken,
    });
    if (error) {
      // The session never switched, so the claim we just stored names the account we
      // are STILL signed in as. Left behind, every launch would retry it, get
      // cannot_claim_self, and report that until the TTL expired — noise about a
      // merge that is not pending, for a sign-in that simply failed.
      if (claimToken) await clearMergeClaim();
      throw error;
    }
    user = data.user;

    // Redeem AFTER the switch, because the RPC moves rows into `auth.uid()` and that
    // has to be the destination account by now.
    if (claimToken) {
      const merged = await redeemMergeClaim(claimToken);
      if (!merged) {
        // Signed in, but the journal has not moved. Nothing is lost — the claim is
        // unconsumed and the anonymous account is intact — but the user's entries are
        // invisible until a retry succeeds, so say so rather than let them find an
        // empty journal.
        throw new AnonymousDataMergeDeferredError();
      }
    }
  } else {
    // Runtime returns { user, session } for the id-token path (the declared
    // OAuth-web return type doesn't cover it), so read defensively.
    user = extractUser(linkData);
  }

  // The link succeeded but its (loosely-typed) response didn't carry the
  // now-permanent user — either no user at all, or a stale one still flagged
  // is_anonymous. Re-read authoritatively so callers don't render signed-out
  // after a successful upgrade.
  if (!user || user.is_anonymous) {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  }

  // Persist the display name Apple/Google only surface on first authorization.
  if (fullName && user && !hasName(user)) {
    const { data } = await supabase.auth.updateUser({ data: { full_name: fullName } });
    user = data.user ?? user;
  }
  return user;
}

function extractUser(data: unknown): User | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { user?: User | null; session?: Session | null };
  return d.user ?? d.session?.user ?? null;
}

function hasName(user: User): boolean {
  const meta = user.user_metadata ?? {};
  return typeof meta.full_name === 'string' && meta.full_name.trim().length > 0;
}

/** Read the live Supabase user (identities drive signed-in state). */
export async function currentUser(): Promise<User | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user;
}

/** Sign out of the linked account. A fresh anonymous session is created lazily
 *  by the next `ensureSupabaseAuth()` call, so the app keeps working offline. */
export async function nativeSignOut(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // Not signed into Google natively — nothing to revoke.
  }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/** Permanently delete the user's account. The delete_account RPC removes the
 *  caller's auth.users row; every user-owned table is ON DELETE CASCADE, so all
 *  their data is purged server-side. Then sign out locally — the next
 *  ensureSupabaseAuth() lazily creates a fresh anonymous user, so the app keeps
 *  working as a new, empty account. */
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_account');
  if (error) throw error;
  // The account is gone server-side now; local sign-out is best-effort cleanup — a
  // failure here must NOT surface as "delete failed" and make the user retry a
  // deletion that already succeeded. The stale/invalid session is replaced by a
  // fresh anonymous one on the next ensureSupabaseAuth() regardless.
  await nativeSignOut().catch(() => {});
}
