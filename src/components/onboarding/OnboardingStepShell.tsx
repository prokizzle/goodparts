import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { canGoBack, dotCount, activeDotIndex } from './onboardingNavigation';
import { skipOrDoneLabel, TOTAL_ONBOARDING_STEPS } from './onboardingCopy';
import { cloudTranscriptionEnabled } from '../../services/transcription/registry';

interface OnboardingStepShellProps {
  step: number;
  onBack: () => void;
  onSkip: () => void;
  children: React.ReactNode;
}

export function OnboardingStepShell({
  step,
  onBack,
  onSkip,
  children,
}: OnboardingStepShellProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(type);
  // One fewer step when cloud transcription is off (the transcription select step is
  // hidden — see app/onboarding.tsx), so the dots + Done label track the real length.
  const total = cloudTranscriptionEnabled() ? TOTAL_ONBOARDING_STEPS : TOTAL_ONBOARDING_STEPS - 1;
  const skipLabel = skipOrDoneLabel(step, total);
  const showBack = canGoBack(step);
  const numDots = dotCount(total);
  const activeIndex = activeDotIndex(step);

  return (
    <>
      <View style={styles.topBar}>
        {showBack ? (
          <TouchableOpacity onPress={onBack}>
            <GoodPartsIcon name="chevronLeft" size={28} color={colors.primary} style={styles.backText} />
          </TouchableOpacity>
        ) : (
          <View style={styles.backPlaceholder} />
        )}
        {step > 0 ? (
          <View style={styles.dots}>
            {Array.from({ length: numDots }).map((_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  i === activeIndex && [
                    styles.dotActive,
                    { backgroundColor: colors.primary },
                  ],
                ]}
              />
            ))}
          </View>
        ) : (
          <View />
        )}
        <TouchableOpacity onPress={onSkip}>
          <Text style={[styles.skipText, { color: colors.textSecondary }]}>
            {skipLabel}
          </Text>
        </TouchableOpacity>
      </View>
      {children}
    </>
  );
}

// Factory (not a module-level StyleSheet) because skipText needs the themed
// typography, which only exists inside the hook.
const makeStyles = (type: ReturnType<typeof useTheme>['type']) => StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  backPlaceholder: { width: 32 },
  backText: { fontSize: 28, fontWeight: '300' },
  skipText: {
    fontFamily: type.captionBold.fontFamily,
    fontSize: 13,
    fontWeight: '600',
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(46,59,42,0.18)',
  },
  dotActive: { width: 22 },
});
