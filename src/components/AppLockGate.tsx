import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, AppState, StyleSheet, type AppStateStatus } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { getAppLock } from '../services/appLockPreferences';
import { Radius } from '../design-tokens/spacing';
import { useTheme } from '../theme/ThemeContext';
import { GoodPartsIcon } from './GoodPartsIcon';

// Gates the app behind a biometric prompt when App lock is enabled. Re-locks
// whenever the app leaves the foreground, so returning to it requires Face ID /
// passcode again. When the device has no biometrics enrolled it fails open
// rather than trapping the user out of their journal.
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { colors, type } = useTheme();
  const [locked, setLockedState] = useState(false);
  const [authing, setAuthing] = useState(false);
  const enabledRef = useRef(false);
  const lockedRef = useRef(false); // mirrors `locked` for use inside stable listeners
  const authingRef = useRef(false); // guards against overlapping prompts (race)

  const setLocked = useCallback((v: boolean) => {
    lockedRef.current = v;
    setLockedState(v);
  }, []);

  const authenticate = useCallback(async () => {
    if (authingRef.current) return; // a prompt is already in flight — don't stack another
    authingRef.current = true;
    setAuthing(true);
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
      if (result.success) setLocked(false);
    } catch {
      // Leave locked on error; the user can retry with the Unlock button.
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
      <Text style={[type.title2, { color: colors.textPrimary, marginBottom: 8 }]}>GoodParts is locked</Text>
      <Text style={[type.body, { color: colors.textSecondary, marginBottom: 28, textAlign: 'center' }]}>
        Unlock to continue your practice.
      </Text>
      <TouchableOpacity
        style={[styles.button, { backgroundColor: colors.primary }]}
        onPress={authenticate}
        disabled={authing}
        activeOpacity={0.8}
        accessibilityRole="button"
      >
        <Text style={[type.headline, { color: colors.textOnPrimary }]}>
          {authing ? 'Unlocking…' : 'Unlock'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40 },
  glyph: { marginBottom: 18 },
  button: { paddingHorizontal: 32, paddingVertical: 14, borderRadius: Radius.pill },
});
