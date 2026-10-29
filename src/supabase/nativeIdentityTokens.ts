/**
 * The native identity sheets, as tokens Supabase can take (split out of auth.ts, GOO-550).
 *
 * This part of auth.ts has nothing to do with the merge-claim machinery, so it lives on its own:
 * the Apple and Google sheets, cancellation, the Google configuration check, and the failure
 * classification that GOO-491 added.
 */
import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import {
  GoogleSignin,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import * as Sentry from '@sentry/react-native';

import { toError } from '../utils/errors';
import {
  GoogleSignInError,
  classifyGoogleSignInError,
  googleSignInSentryTags,
} from '../services/googleSignInErrors';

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

export interface NativeToken {
  token: string;
  accessToken?: string;
  /**
   * Apple only: the RAW nonce. Apple signs its SHA-256 hash into the id_token, so whoever checks
   * the token (Supabase, bind-session) needs the raw value that hashes to it (GOO-1000).
   */
  nonce?: string;
  fullName: string | null;
}

function isAppleCancel(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { code?: string }).code === 'ERR_REQUEST_CANCELED'
  );
}

export async function appleToken(): Promise<NativeToken> {
  // A fresh nonce per sheet ties the token to this one sign-in attempt (GOO-1000, ADR 022's D3
  // follow-up). Apple signs the hash into the token, and Supabase and bind-session check the raw
  // value. It is not a server challenge, so the replay ledger still does the anti-replay work.
  const nonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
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
  return { token: credential.identityToken, nonce, fullName: parts || null };
}

export async function googleToken(): Promise<NativeToken> {
  configureGoogle();
  let response: Awaited<ReturnType<typeof GoogleSignin.signIn>>;
  try {
    // hasPlayServices is inside the try on purpose: a device without (or with outdated)
    // Play services throws PLAY_SERVICES_NOT_AVAILABLE here, not from signIn().
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: false });
    response = await GoogleSignin.signIn();
  } catch (e) {
    // Classified rather than swallowed (GOO-491): on Android every failure used to reach
    // the screen as a generic "Sign-in failed" with no Sentry capture, so DEVELOPER_ERROR
    // (an unregistered signing-certificate SHA-1 — the Play App Signing key rather than
    // the upload key — or a wrong client id), a missing Play services, and a plain cancel
    // were indistinguishable in production. Only a cancel is not worth reporting.
    const kind = classifyGoogleSignInError(e, statusCodes);
    if (kind === 'cancelled') throw new AuthCancelledError();
    const failure = new GoogleSignInError(kind, e);
    Sentry.captureException(failure, {
      tags: googleSignInSentryTags(failure),
      extra: { platform: Platform.OS, message: toError(e).message },
    });
    throw failure;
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
