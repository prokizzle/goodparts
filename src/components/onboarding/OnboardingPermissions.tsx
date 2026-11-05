import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Linking, useWindowDimensions } from 'react-native';
import { AudioModule } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { InlineError } from '../primitives/InlineError';
import { stepCopyFor, PERMISSION_ITEMS } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';
import { ICON_TILE, permCardLayout } from './permCardLayout';
import {
  appLockState,
  grantState,
  isNotificationGranted,
  permissionFeedback,
  type PermissionState,
} from './permissionOutcome';
import {
  enableAppLockWithBiometrics,
  APP_LOCK_UNAVAILABLE_MESSAGE,
} from '../../services/biometricAppLock';
import { enableRemindersFromPermissionGrant } from '../../services/reminderActivation';
import { syncPushTokenToServer } from '../../services/pushTokenSync';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { duringPermissionPrompt, trackOnboardingPermissionResult } from '../../services/onboardingMetrics';

interface OnboardingPermissionsProps {
  onNext: () => void;
}

const copy = stepCopyFor('permissions');

/** Asks for one permission and reports the row's resulting state. May throw. */
async function requestPermission(index: number): Promise<PermissionState> {
  if (index === 0) {
    // Only the system dialog counts as a prompt: the gate holds its relock just for it (GOO-1108).
    const mic = await duringPermissionPrompt(() => AudioModule.requestRecordingPermissionsAsync());
    return grantState(mic.granted);
  }
  if (index === 1) {
    const notif = await duringPermissionPrompt(() => Notifications.requestPermissionsAsync());
    // Only a real grant arms the schedule — never a denial, never an undetermined result.
    if (!isNotificationGranted(notif)) return 'denied';
    // The permission being granted is not the same as the schedule being armed. If
    // activation failed there is nothing to confirm, so the row offers Retry rather
    // than claiming a reminder that will not arrive.
    const armed = await enableRemindersFromPermissionGrant();
    // The launch-time sync deliberately never prompts (GOO-489), so a fresh install
    // reaches here with no token registered; now that the user has granted it, mint
    // and send. Fire-and-forget: a failure costs a completion push, not onboarding.
    void syncPushTokenToServer().catch(() => {});
    return armed ? 'granted' : 'failed';
  }
  // Only a written preference earns the check — never an app lock that was not enabled.
  return appLockState(await enableAppLockWithBiometrics('Confirm to lock GoodParts'));
}

export function OnboardingPermissions({ onNext }: OnboardingPermissionsProps) {
  const { colors, type, textScale } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  // When the title cannot fit beside the pill, the control drops under the text (goodparts-5kdf).
  const { fontScale, width } = useWindowDimensions();
  const layout = permCardLayout(fontScale, width, textScale);
  const [states, setStates] = useState<Record<number, PermissionState>>({});

  const mark = (i: number, state: PermissionState) => setStates((prev) => ({ ...prev, [i]: state }));

  // A denial or a thrown request used to leave the row silently unchanged (and the
  // throw unhandled). Every outcome now lands on the row.
  // Each answer is also an onboarding_permission_result event (GOO-1102), sent only with analytics
  // consent: which permission, and the row's outcome.
  const handleAllow = async (i: number) => {
    let outcome: PermissionState;
    try {
      outcome = await requestPermission(i);
    } catch {
      outcome = 'failed';
    }
    mark(i, outcome);
    trackOnboardingPermissionResult(i, outcome);
  };

  const openSettings = async (i: number) => {
    try {
      await Linking.openSettings();
    } catch {
      mark(i, 'failed');
    }
  };

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      {/* Decorative punctuation (WCAG 1.4.3 decoration exemption) on the view's one accent. */}
      <Text style={[type.display, base.headline, { fontSize: 30 }]}>
        We'll need your mic<Text style={base.accentMark}>.</Text>
      </Text>
      <Text style={[type.subheadline, base.subCopy]}>{copy.subCopy}</Text>
      <View style={base.list}>
        {PERMISSION_ITEMS.map((p, i) => {
          const feedback = permissionFeedback(states[i]);
          return (
            <View
              key={i}
              style={[
                styles.permCard,
                layout.card,
                { backgroundColor: colors.surfaceCard, borderColor: colors.hairline },
                states[i] === 'granted' && { borderColor: colors.success },
              ]}
            >
              <View style={layout.head}>
                <View style={[styles.permIcon, { backgroundColor: colors.surface }]}>
                  <GoodPartsIcon name={p.icon} size={20} color={colors.textPrimary} />
                </View>
                <View style={styles.text}>
                  <View style={layout.titleRow}>
                    <Text style={[type.headline, layout.title]}>{p.title}</Text>
                    {p.required && (
                      <View style={[styles.requiredBadge, { backgroundColor: `${colors.primary}14` }]}>
                        <Text style={[type.badgeLabel, { color: colors.primary }]}>Required</Text>
                      </View>
                    )}
                  </View>
                  <Text style={[type.caption, styles.desc, { color: colors.textSecondary }]}>{p.desc}</Text>
                  {feedback ? (
                    <InlineError
                      message={feedback.message}
                      retryLabel={feedback.actionLabel}
                      onRetry={() => (feedback.action === 'openSettings' ? openSettings(i) : handleAllow(i))}
                    />
                  ) : null}
                </View>
              </View>
              {states[i] === 'granted' ? (
                // The check glyph is the row's only record of the grant, and VoiceOver
                // skips icon-only Views — the label keeps the state audible.
                <View
                  style={[styles.permCheck, { backgroundColor: colors.success }]}
                  accessible={true}
                  accessibilityLabel="Enabled"
                >
                  <GoodPartsIcon name="check" size={12} color={colors.textOnPrimary} />
                </View>
              ) : states[i] === 'unavailable' ? (
                <Text style={[type.caption, styles.unavailableText, layout.unavailableText, { color: colors.textMuted }]}>
                  {APP_LOCK_UNAVAILABLE_MESSAGE}
                </Text>
              ) : (
                // "Continue", not "Allow" or "Enable". This button precedes the SYSTEM
                // permission alert, and Guideline 5.1.1(iv) treats a custom button that
                // mirrors the alert's affirmative as directing the user's answer — build
                // 1.0 (73) was rejected for exactly this control when it read "Allow".
                // Apple's own remediation names "Continue" and "Next"; "Enable" carries
                // the same affirmative sense, so it is not worth a second citation.
                // Three rows all say the same word — the label carries which one this is.
                <TouchableOpacity
                  activeOpacity={ActiveOpacity}
                  style={[styles.enableBtn, { backgroundColor: `${colors.primary}14` }]}
                  onPress={() => handleAllow(i)}
                  accessibilityRole="button"
                  accessibilityLabel={`Continue to ${p.title}`}
                >
                  <Text style={[type.captionBold, styles.enableText, { color: colors.primary }]}>Continue</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}
      </View>
      <TouchableOpacity style={base.cta} onPress={onNext} activeOpacity={0.85} accessibilityRole="button">
        <Text style={base.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const CHECK_SIZE = 26;

const styles = StyleSheet.create({
  // Direction, alignment and gap come from permCardLayout.
  permCard: {
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: 0.5,
  },
  permIcon: { width: ICON_TILE, height: ICON_TILE, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  // minWidth 0 lets the column shrink below its content, so the title row wraps instead of overflowing.
  text: { flex: 1, minWidth: 0 },
  desc: { marginTop: Spacing.xs },
  requiredBadge: { paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, borderRadius: Radius.sm },
  permCheck: { width: CHECK_SIZE, height: CHECK_SIZE, borderRadius: CHECK_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  enableBtn: {
    minHeight: HitTarget,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.pill,
  },
  enableText: { fontSize: 11 },
  unavailableText: { fontSize: 11 },
});
