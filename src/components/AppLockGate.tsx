import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, AppState, StyleSheet, type AppStateStatus } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { getAppLock } from '../services/appLockPreferences';
import { HitTarget, Radius, Spacing } from '../design-tokens/spacing';
import { useTheme } from '../theme/ThemeContext';
import { GoodPartsIcon } from './GoodPartsIcon';
import { InlineError } from './primitives/InlineError';
import { LockScreenRecording } from './recording/LockScreenRecording';

const CANCELLED_MESSAGE = 'Unlock was cancelled. Tap Unlock when you are ready.';
const FAILED_MESSAGE = "Couldn't unlock. Try again.";

// Gates the app behind a biometric prompt when App lock is enabled. Re-locks
// whenever the app leaves the foreground, so returning to it requires Face ID /
// passcode again. When the device has no biometrics enrolled it fails open
// rather than trapping the user out of their journal.
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { colors, type } = useTheme();
  const [locked, setLockedState] = useState(false);
  const [authing, setAuthing] = useState(false);
  // A failed or cancelled prompt used to leave the lock screen unchanged, so the
  // user could not tell a dismissed prompt from one that never appeared.
  const [authError, setAuthError] = useState<string | null>(null);
  // A take stopped from the lock screen is still saving (GOO-738). Its failure is shown only on
  // the lock screen, so no unlock (tapped or prompted on return) may unmount it until it settles.
  const [recordingSaving, setRecordingSavingState] = useState(false);
  const enabledRef = useRef(false);
  const lockedRef = useRef(false); // mirrors `locked` for use inside stable listeners
  const authingRef = useRef(false); // guards against overlapping prompts (race)
  const recordingSavingRef = useRef(false); // mirrors `recordingSaving` for the stable prompt

  const setLocked = useCallback((v: boolean) => {
    lockedRef.current = v;
    setLockedState(v);
  }, []);

  const setRecordingSaving = useCallback((saving: boolean) => {
    recordingSavingRef.current = saving;
    setRecordingSavingState(saving);
  }, []);

  const authenticate = useCallback(async () => {
    if (authingRef.current) return; // a prompt is already in flight — don't stack another
    if (recordingSavingRef.current) return;
    authingRef.current = true;
    setAuthing(true);
    setAuthError(null);
    try {
      const enrolled = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
      if (!enrolled) {
        setLocked(false); // fail open — can't gate a device with no biometrics set up
        return;
      }
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock GoodParts',
        fallbackLabel: 'Use passcode',
      });
      if (result.success) {
        setLocked(false);
      } else {
        const cancelled = result.error === 'user_cancel' || result.error === 'system_cancel' || result.error === 'app_cancel';
        setAuthError(cancelled ? CANCELLED_MESSAGE : FAILED_MESSAGE);
      }
    } catch {
      // Stay locked; say so next to the Unlock button so the retry is obvious.
      setAuthError(FAILED_MESSAGE);
    } finally {
      authingRef.current = false;
      setAuthing(false);
    }
  }, [setLocked]);

  // On mount: lock immediately if the pref is on, then prompt.
  useEffect(() => {
    let active = true;
    getAppLock()
      .then(({ enabled }) => {
        if (!active) return;
        enabledRef.current = enabled;
        if (enabled) {
          setLocked(true);
          authenticate();
        }
      })
      .catch(() => {}); // a failed pref read just leaves the app unlocked
    return () => {
      active = false;
    };
  }, [authenticate, setLocked]);

  // Re-lock on backgrounding; re-check the pref on return to foreground. Reading
  // the pref on every foreground means a disable from Settings un-traps the user
  // even though the background handler may have optimistically locked.
  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') {
        getAppLock()
          .then(({ enabled }) => {
            enabledRef.current = enabled;
            if (!enabled) {
              setLocked(false); // app lock turned off while away — never strand the user
              return;
            }
            if (lockedRef.current) authenticate();
          })
          .catch(() => {});
      } else if (enabledRef.current) {
        setLocked(true);
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [authenticate, setLocked]);

  if (!locked) return <>{children}</>;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <GoodPartsIcon name="lock" size={44} color={colors.textPrimary} style={styles.glyph} />
      <Text style={[type.title2, styles.title, { color: colors.textPrimary }]}>GoodParts is locked</Text>
      <Text style={[type.body, styles.body, { color: colors.textSecondary }]}>
        Unlock to continue your practice.
      </Text>
      <TouchableOpacity
        style={[styles.button, { backgroundColor: colors.primary }, recordingSaving && styles.buttonHeld]}
        onPress={authenticate}
        disabled={authing || recordingSaving}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityState={{ busy: authing, disabled: authing || recordingSaving }}
      >
        <Text style={[type.headline, { color: colors.textOnPrimary }]}>
          {authing ? 'Unlocking…' : 'Unlock'}
        </Text>
      </TouchableOpacity>
      {authError ? <InlineError message={authError} style={styles.error} /> : null}
      {/* Its own child, not a hook here: see useLockScreenTake on why the adoption must not
          run in this component. */}
      <LockScreenRecording onSavingChange={setRecordingSaving} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xxxl },
  glyph: { marginBottom: Spacing.lg },
  title: { marginBottom: Spacing.sm },
  body: { marginBottom: Spacing.xxl, textAlign: 'center' },
  button: {
    minHeight: HitTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xxxl,
    paddingVertical: Spacing.md,
    borderRadius: Radius.pill,
  },
  buttonHeld: { opacity: 0.6 },
  error: { marginTop: Spacing.md },
});
