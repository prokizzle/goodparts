import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { hitSlopToReach, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { canGoBack, canSkip, dotCount, activeDotIndex } from './onboardingNavigation';
import { skipOrDoneLabel, TOTAL_ONBOARDING_STEPS } from './onboardingCopy';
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
  const styles = makeStyles(colors, type);
  // The same steps in every build (GOO-918), so the dots + Done label track TOTAL_ONBOARDING_STEPS.
  const total = TOTAL_ONBOARDING_STEPS;
  const skipLabel = skipOrDoneLabel(step, total);
  const showBack = canGoBack(step);
  // No Skip on Welcome or the consent cards (GOO-1102): skipping must never pass them by.
  const showSkip = canSkip(step);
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
            <GoodPartsIcon name="chevronLeft" size={28} color={colors.primary} />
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
        {showSkip ? (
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
        ) : (
          <View style={styles.skipPlaceholder} />
        )}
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

const DOT_SIZE = 6;
const DOT_ACTIVE_WIDTH = 22;

// Factory (not a module-level StyleSheet) because skipText needs the themed
// typography and the dots the themed hairline, which only exist inside the hook.
const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) => StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.screenHorizontal,
    paddingVertical: Spacing.md,
  },
  backPlaceholder: { width: Spacing.xxxl },
  skipPlaceholder: { width: Spacing.xxxl },
  skipText: {
    fontFamily: type.captionBold.fontFamily,
    fontSize: 13,
    fontWeight: '600',
  },
  dots: { flexDirection: 'row', gap: Spacing.sm },
  dot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    backgroundColor: colors.hairlineStrong,
  },
  dotActive: { width: DOT_ACTIVE_WIDTH },
});
