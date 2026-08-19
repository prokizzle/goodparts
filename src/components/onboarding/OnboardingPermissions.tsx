import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { AudioModule } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius } from '../../design-tokens/spacing';
import { Tracking } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { STEP_COPY, PERMISSION_ITEMS } from './onboardingCopy';
import {
  enableAppLockWithBiometrics,
  APP_LOCK_UNAVAILABLE_MESSAGE,
} from '../../services/biometricAppLock';
import { enableRemindersFromPermissionGrant } from '../../services/reminderActivation';
import { syncPushTokenToServer } from '../../services/notifications';
import { ActiveOpacity } from '../../design-tokens/interaction';

interface OnboardingPermissionsProps {
  onNext: () => void;
}

const copy = STEP_COPY[4];

/**
 * `unavailable` is kept distinct from the un-acted-on state because the App lock
 * row is the one permission the user cannot fix by tapping again — no biometric
 * hardware or nothing enrolled means the tap will never succeed, so the row says
 * so instead of leaving an Enable button that silently does nothing.
 */
type PermissionState = 'idle' | 'granted' | 'unavailable';

export function OnboardingPermissions({ onNext }: OnboardingPermissionsProps) {
  const { colors, type } = useTheme();
  const [states, setStates] = useState<Record<number, PermissionState>>({});

  const handleAllow = async (i: number) => {
    const mark = (state: PermissionState) => setStates((prev) => ({ ...prev, [i]: state }));

    if (i === 0) {
      const mic = await AudioModule.requestRecordingPermissionsAsync();
      mark(mic.granted ? 'granted' : 'idle');
      return;
    }
    if (i === 1) {
      const notif = await Notifications.requestPermissionsAsync();
      // Only a real grant arms the schedule — never a denial, never an
      // undetermined result. Until this call existed the permission was
      // requested and then dropped, so nothing was ever sent.
      if (!(notif.granted ?? notif.status === 'granted')) {
        mark('idle');
        return;
      }
      // The permission being granted is not the same as the schedule being
      // armed. If activation failed there is nothing to confirm, so the row
      // stays actionable rather than claiming a reminder that will not arrive.
      mark((await enableRemindersFromPermissionGrant()) ? 'granted' : 'idle');
      // The launch-time sync deliberately never prompts (GOO-489), so a fresh install
      // reaches here with no token registered; now that the user has granted it, mint
      // and send. Fire-and-forget: a failure costs a completion push, not onboarding.
      void syncPushTokenToServer().catch(() => {});
      return;
    }

    // Previously this branch set `ok = true` without calling anything, so the row
    // painted a green "Keep your entries private" confirmation over an app lock
    // that was never enabled. Only a written preference earns the check now.
    const result = await enableAppLockWithBiometrics('Confirm to lock GoodParts');
    mark(result.ok ? 'granted' : result.reason === 'unavailable' ? 'unavailable' : 'idle');
  };

  const styles = makeStyles(colors, type);

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
          (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
      <Text style={[type.display, { fontSize: 30, marginTop: 10 }]}>
        We'll need your mic<Text style={{ color: colors.accent }}>.</Text>
      </Text>
      <Text style={[type.subheadline, { marginTop: 10, color: colors.textSecondary }]}>
        {copy.subCopy}
      </Text>
      <View style={{ marginTop: 24, gap: 12 }}>
        {PERMISSION_ITEMS.map((p, i) => (
          <View key={i} style={[styles.permCard, states[i] === 'granted' && { borderColor: colors.success }]}>
            <View style={styles.permIcon}><GoodPartsIcon name={p.icon} size={20} color={colors.textPrimary} /></View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={type.headline}>{p.title}</Text>
                {p.required && (
                  <View style={styles.requiredBadge}>
                    <Text style={styles.requiredText}>Required</Text>
                  </View>
                )}
              </View>
              <Text style={[type.caption, { color: colors.textSecondary, marginTop: 2 }]}>{p.desc}</Text>
            </View>
            {states[i] === 'granted' ? (
              // The check glyph is the row's only record of the grant, and VoiceOver
              // skips icon-only Views — the label keeps the state audible.
              <View style={styles.permCheck} accessible={true} accessibilityLabel="Enabled"><GoodPartsIcon name="check" size={12} color="#fff" /></View>
            ) : states[i] === 'unavailable' ? (
              <Text style={styles.unavailableText}>{APP_LOCK_UNAVAILABLE_MESSAGE}</Text>
            ) : (
              // Three rows all say "Enable" — the label carries which one this is.
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                style={styles.enableBtn}
                onPress={() => handleAllow(i)}
                accessibilityRole="button"
                accessibilityLabel={`Enable ${p.title}`}
              >
                <Text style={styles.enableText}>Enable</Text>
              </TouchableOpacity>
            )}
          </View>
        ))}
      </View>
      <TouchableOpacity style={styles.cta} onPress={onNext} activeOpacity={0.85} accessibilityRole="button">
        <Text style={styles.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) => StyleSheet.create({
  screen: { padding: 32, paddingBottom: 160 },
  cta: { marginTop: 32, height: 54, borderRadius: Radius.xl, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
  ctaText: { fontFamily: type.headline.fontFamily, fontSize: 15, fontWeight: '700', color: colors.textOnPrimary },
  permCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard, borderWidth: 0.5, borderColor: colors.hairline },
  permIcon: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  requiredBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.primary + '14' },
  requiredText: { fontFamily: type.captionBold.fontFamily, fontSize: 9, fontWeight: '600', color: colors.primary, letterSpacing: Tracking.wide },
  permCheck: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  enableBtn: { minHeight: HitTarget, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.pill, backgroundColor: colors.primary + '14' },
  enableText: { fontFamily: type.captionBold.fontFamily, fontSize: 11, fontWeight: '600', color: colors.primary },
  unavailableText: { fontFamily: type.caption.fontFamily, fontSize: 11, color: colors.textMuted, flexShrink: 1, textAlign: 'right', maxWidth: 118 },
});
