import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { hitSlopToReach } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { canGoBack, dotCount, activeDotIndex } from './onboardingNavigation';
import { skipOrDoneLabel, TOTAL_ONBOARDING_STEPS } from './onboardingCopy';
import { cloudTranscriptionEnabled } from '../../services/transcription/registry';
import { ActiveOpacity } from '../../design-tokens/interaction';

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
          <TouchableOpacity
            activeOpacity={ActiveOpacity}
            onPress={onBack}
            hitSlop={BACK_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <GoodPartsIcon name="chevronLeft" size={28} color={colors.primary} style={styles.backText} />
          </TouchableOpacity>
        ) : (
          <View style={styles.backPlaceholder} />
        )}
        {step > 0 ? (
          <View
            style={styles.dots}
            accessible={true}
            // Mirrors the dots exactly: the welcome step has no dot, so the
            // announced position counts within the dot row, not the raw step
            // list (which is one longer and read "of 7" over six dots).
            accessibilityLabel={`Step ${activeIndex + 1} of ${numDots}`}
          >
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
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={onSkip}
          hitSlop={SKIP_SLOP}
          accessibilityRole="button"
        >
          <Text style={[styles.skipText, { color: colors.textSecondary }]}>
            {skipLabel}
          </Text>
        </TouchableOpacity>
      </View>
      {children}
    </>
  );
}

// GOO-439: both touchables' visuals are bare text glyphs — the '‹' chevron is
// ~10pt of advance width (not its 28pt em box) and Skip/Done runs ~26-32pt at
// 13pt bold. Widths are underestimated so the slop errs large.
// Bare '‹' glyph advance varies by platform font (SF ~11pt, Roboto ~9pt at
// this size) — 8 is the conservative cross-platform width floor.
const BACK_SLOP = hitSlopToReach(8, 28);
const SKIP_SLOP = hitSlopToReach(24, 17);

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
