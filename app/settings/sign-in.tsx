import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as AppleAuthentication from 'expo-apple-authentication';
import { GoogleSigninButton } from '@react-native-google-signin/google-signin';

import { useTheme } from '../../src/theme/ThemeContext';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { signIn, AuthCancelledError, type AuthProvider } from '../../src/services/accountAuth';
import { GoogleSignInError, googleSignInFailureCopy } from '../../src/services/googleSignInErrors';
import {
  AnonymousDataMergeDeferredError,
  AnonymousDataWouldBeLostError,
  SignInBusyError,
  SignInSupersededError,
  anonymousDataWarning,
  mergeDeferredWarning,
  signInBusyWarning,
} from '../../src/services/anonymousDataGuard';
import { useJournalStore } from '../../src/store/journalStore';
import { hasPendingMergeClaim } from '../../src/supabase/auth';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { Radius, Spacing, hitSlopToReach } from '../../src/design-tokens/spacing';
import { InlineError } from '../../src/components/primitives';
import { useRevenueCat } from '../../src/revenuecat/provider';

const SIGN_IN_FAILED_MESSAGE = 'We couldn’t sign you in. Please try again.';

export default function SignInScreen() {
  // `resolved`, not `scheme`: scheme stays 'system' on a dark device, and the brand buttons
  // must match the palette actually in use.
  const { colors, resolved, type } = useTheme();
  const { syncPurchases } = useRevenueCat();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [pending, setPending] = useState<AuthProvider | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Set synchronously on tap. `pending` is read from the render that handled the tap, and two
  // taps before the next render share it, so it cannot stop a second native flow on its own.
  const inFlight = useRef(false);
  // The Close button stays live while a sign-in runs, so the flow can outlive this screen. Once
  // the screen has unmounted, navigating back would pop whatever the user has moved to since.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Inline while the screen is up. A failure that lands after Close would set state on a screen
  // that is gone, and the user would hear nothing, so it falls back to the Alert this screen used
  // before these failures moved inline.
  const reportFailure = (inline: string, title: string, message: string) => {
    if (mounted.current) setFailure(inline);
    else Alert.alert(title, message);
  };

  const handleSignIn = async (provider: AuthProvider) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(provider);
    setFailure(null);
    // Whether the store has been re-bootstrapped by the time we leave. If the session swapped
    // and something after the swap then failed (the merge-claim redemption, say), the store has
    // already adopted and cleared the new account via its auth subscription, but nothing has
    // loaded that account's journal yet (GOO-556). Every exit re-bootstraps; this only avoids
    // doing it twice on the paths that already did.
    let reBootstrapped = false;
    const syncedClaimUids = new Set<string>();
    const syncClaimedPurchases = async (uid: string) => {
      // Claimed synchronously so two callers in the same tick cannot both sync, but
      // released on failure so a later hand-off can retry a transient sync failure
      // (offline, timeout) instead of leaving the purchase stuck on the anonymous customer.
      if (syncedClaimUids.has(uid)) return;
      syncedClaimUids.add(uid);
      try {
        await syncPurchases(uid);
      } catch {
        syncedClaimUids.delete(uid);
      }
    };
    try {
      const account = await signIn(provider, {
        onAnonymousClaimed: syncClaimedPurchases,
      });
      // signIn resolves without throwing even if the session didn't end up
      // permanent (deriveAccount → signed-out). Don't navigate away as if it
      // worked — surface a failure and stay put.
      if (!account.signedIn) {
        reportFailure(SIGN_IN_FAILED_MESSAGE, 'Sign-in failed', SIGN_IN_FAILED_MESSAGE);
        return;
      }
      // Re-bootstrap: on a new device the fallback path switches uid, so reload
      // the store from the now-permanent session to surface the account's data.
      // initialize() handles its own errors (captures to Sentry, sets store.error,
      // never rethrows), so no catch is needed here.
      await useJournalStore.getState().initialize({ onAnonymousClaimed: syncClaimedPurchases });
      reBootstrapped = true;
      if (mounted.current) router.back();
    } catch (e) {
      // A newer sign-in replaced this one after it stalled. Anything this flow would say now is
      // stale, so say nothing. The re-bootstrap below still runs: this flow may have switched the
      // session before it noticed, the newer flow may have given up without switching, and a
      // bootstrap that found the claim gate busy leaves the reload to whoever held it, which was
      // this flow. A second bootstrap for the same session is harmless (GOO-523).
      if (e instanceof SignInSupersededError) return;
      // Refused rather than failed: this device holds entries that signing in to
      // an existing account would strand, so nothing happened on purpose. Say so
      // in those terms — "sign-in failed, try again" would invite the user to
      // retry until it worked, which is exactly what must not happen (GOO-354).
      // Signed in, but the journal has not moved across yet. The session HAS
      // switched, so this is not a failed sign-in — reload and leave, then explain
      // why the journal looks emptier than they expect. It is retried by the initialize()
      // below, on every return to the foreground, when the network comes back, and at the next
      // launch (GOO-523).
      if (e instanceof AnonymousDataMergeDeferredError) {
        await useJournalStore.getState().initialize({ onAnonymousClaimed: syncClaimedPurchases });
        reBootstrapped = true;
        // That re-bootstrap often finishes the merge itself: an earlier response that was lost, or
        // an abort after the server had committed. Say the entries have not moved only while a
        // claim is still waiting; otherwise they are already on screen (GOO-523).
        if (await hasPendingMergeClaim(useJournalStore.getState().uid)) {
          const warning = mergeDeferredWarning();
          Alert.alert(warning.title, warning.message);
        }
        if (mounted.current) router.back();
        return;
      }
      if (e instanceof AnonymousDataWouldBeLostError) {
        const warning = anonymousDataWarning(
          e.entryCount,
          e.pendingTakeCount,
          e.consentWaitingTakeCount,
        );
        Alert.alert(warning.title, warning.message);
        return;
      }
      // An earlier sign-in is still finishing (usually one started from this screen before it was
      // closed and opened again), or a merge retry held the claim longer than a sign-in waits.
      // Nothing was changed, so this is neither a failure nor worth retrying until it works.
      if (e instanceof SignInBusyError) {
        const warning = signInBusyWarning(e.reason);
        Alert.alert(warning.title, warning.message);
        return;
      }
      // Dismissing the native sheet is not an error — stay on the screen.
      if (e instanceof AuthCancelledError) return;
      // A classified Google failure says what is actually wrong for the two kinds the
      // user (or the build) can do something about; everything else stays generic
      // (GOO-491). The Sentry capture already happened where it was classified.
      const copy = googleSignInFailureCopy(e instanceof GoogleSignInError ? e.kind : 'other');
      reportFailure(`${copy.title}. ${copy.message}`, copy.title, copy.message);
    } finally {
      inFlight.current = false;
      setPending(null);
      // Cheap on the paths that never switched (a cancelled sheet, a refused sign-in): it
      // re-reads the session already in place. On the paths that DID switch and then failed,
      // it is the only thing that loads the account the store has already switched to.
      if (!reBootstrapped) {
        await useJournalStore.getState().initialize({ onAnonymousClaimed: syncClaimedPurchases });
      }
    }
  };

  const busy = pending !== null;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + Spacing.sm }]}>
        <Pressable
          onPress={() => router.back()}
          // GOO-502/GOO-439: derived, not hand-rolled — floors the 36pt visual
          // at the platform hit target (48 dp on Android, 44 pt on iOS).
          hitSlop={hitSlopToReach(36, 36)}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={({ pressed }) => [styles.closeButton, pressed && { opacity: ActiveOpacity }]}
        >
          <GoodPartsIcon name="close" size={22} color={colors.textSecondary} />
        </Pressable>
      </View>

      <View style={styles.body}>
        <GoodPartsIcon name="sparkles" size={56} color={colors.primary} style={styles.glyph} />

        <Text style={[type.title, styles.title, { color: colors.textPrimary }]}>
          Create your account
        </Text>

        <Text style={[type.body, styles.subtitle, { color: colors.textSecondary }]}>
          Save your parts and sync across devices.
        </Text>

        <View style={styles.buttons}>
          {Platform.OS === 'ios' && (
            <View
              style={[styles.appleWrap, busy && pending !== 'apple' && { opacity: 0.4 }]}
              pointerEvents={busy ? 'none' : 'auto'}
            >
              {pending === 'apple' ? (
                <View style={[styles.appleBusy, { backgroundColor: colors.appleButton }]}>
                  {/* Mirrors the Apple-branded button, which flips black/white with the scheme. */}
                  <ActivityIndicator color={colors.appleButtonText} />
                </View>
              ) : (
                <AppleAuthentication.AppleAuthenticationButton
                  buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                  buttonStyle={
                    resolved === 'dark'
                      ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                      : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                  }
                  cornerRadius={Radius.lg}
                  style={styles.appleButton}
                  onPress={() => handleSignIn('apple')}
                />
              )}
            </View>
          )}

          <View style={styles.googleWrap}>
            {pending === 'google' ? (
              // Mirrors the Google-branded button, which follows the scheme (Light/Dark).
              <View style={[styles.googleBusy, { borderColor: colors.hairline, backgroundColor: colors.googleButton }]}>
                <ActivityIndicator color={colors.googleButtonText} />
              </View>
            ) : (
              <GoogleSigninButton
                size={GoogleSigninButton.Size.Wide}
                color={
                  resolved === 'dark'
                    ? GoogleSigninButton.Color.Dark
                    : GoogleSigninButton.Color.Light
                }
                disabled={busy}
                onPress={() => handleSignIn('google')}
                style={styles.googleButton}
              />
            )}
          </View>
        </View>
        {failure ? <InlineError message={failure} style={styles.failure} /> : null}

        <Text style={[type.caption, styles.disclaimer, { color: colors.textMuted }]}>
          Signing in links this journal to your account so your parts sync across devices.
          Your entries stay on the same account.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: Spacing.xl,
  },
  closeButton: {
    width: 36,
    height: 36,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    paddingHorizontal: Spacing.xxxl,
    justifyContent: 'center',
    alignItems: 'center',
  },
  glyph: {
    marginBottom: Spacing.xl,
  },
  title: {
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  subtitle: {
    textAlign: 'center',
    marginBottom: Spacing.xxxl,
    maxWidth: 280,
  },
  buttons: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: Spacing.lg,
  },
  appleWrap: {
    alignSelf: 'stretch',
  },
  appleButton: {
    height: 52,
    alignSelf: 'stretch',
  },
  appleBusy: {
    height: 52,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleWrap: {
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  googleButton: {
    height: 52,
    width: 240,
  },
  googleBusy: {
    height: 52,
    alignSelf: 'stretch',
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  failure: {
    alignSelf: 'stretch',
    marginTop: Spacing.md,
  },
  disclaimer: {
    textAlign: 'center',
    marginTop: Spacing.xxxl,
    maxWidth: 300,
  },
});
