import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, AppState, Platform, StyleSheet, type AppStateStatus } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { getAppLock, onAppLockChange } from '../services/appLockPreferences';
import { isPermissionPromptOpen } from '../services/permissionPromptState';
import { HitTarget, Radius, Spacing } from '../design-tokens/spacing';
import { useTheme } from '../theme/ThemeContext';
import { GoodPartsIcon } from './GoodPartsIcon';
import { InlineError } from './primitives/InlineError';
import { LockScreenRecording } from './recording/LockScreenRecording';

// Away this long behind one of the app's own dialogs counts as leaving, even with no `background`.
const PROMPT_AWAY_LOCK_MS = 30_000;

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
  // A leave seen while one of the app's own dialogs was open (GOO-1108): when it started, and
  // whether a real `background` came. Settled on the next `active`.
  const pendingLockRef = useRef<{ since: number; background: boolean } | null>(null);
  // Bumped on every preference write, so a read that started before one does not put back the
  // value it read (GOO-1108).
  const prefVersionRef = useRef(0);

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

  // Follow the preference as it is written (GOO-1108): the first Home after turning the lock on
  // must lock, and Android's biometric prompt need not send an `active` to re-read it.
  useEffect(
    () =>
      onAppLockChange((enabled) => {
        prefVersionRef.current += 1;
        enabledRef.current = enabled;
        if (!enabled) setLocked(false);
      }),
    [setLocked],
  );

  // Re-lock on backgrounding; re-check the pref on return to foreground. Reading
  // the pref on every foreground means a disable from Settings un-traps the user
  // even though the background handler may have optimistically locked.
  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') {
        const pending = pendingLockRef.current;
        pendingLockRef.current = null;
        const leftDuringPrompt =
          pending !== null && (pending.background || Date.now() - pending.since > PROMPT_AWAY_LOCK_MS);
        const version = prefVersionRef.current;
        getAppLock()
          .then((read) => {
            // A write landed while this read was on its way: it already set enabledRef.
            const enabled = version === prefVersionRef.current ? read.enabled : enabledRef.current;
            enabledRef.current = enabled;
            if (!enabled) {
              setLocked(false); // app lock turned off while away — never strand the user
              return;
            }
            if (leftDuringPrompt) setLocked(true);
            if (lockedRef.current) authenticate();
          })
          .catch(() => {
            // The lock was on when they left; an unreadable preference must not open it.
            if (!leftDuringPrompt) return;
            setLocked(true);
            authenticate();
          });
      } else if (enabledRef.current) {
        if (isPermissionPromptOpen()) {
          // The app's own dialog takes it out of `active` too, and locking would unmount the screen
          // that asked (GOO-1108). Remember it instead: a real `background` (Home during the
          // dialog) or a long absence still locks on return. Only iOS's `background` is a real
          // leave: Android reports its own dialog as `background`, so there only time away counts.
          const pending = pendingLockRef.current;
          pendingLockRef.current = {
            since: pending?.since ?? Date.now(),
            background: (pending?.background ?? false) || (state === 'background' && Platform.OS === 'ios'),
          };
        } else {
          setLocked(true);
        }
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
      {/* A cancel only echoes the user's own dismissal, and on a return with a failed take it
          lands just after that failure is spoken, which a second iOS announcement cuts off
          (GOO-738). Android's polite live region queues instead, so it keeps reading it. */}
      {authError ? (
        <InlineError message={authError} style={styles.error} announce={authError !== CANCELLED_MESSAGE} />
      ) : null}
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
