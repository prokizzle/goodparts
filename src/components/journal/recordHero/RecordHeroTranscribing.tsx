import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Typography } from '../../../design-tokens/typography';
import { useTheme } from '../../../theme/ThemeContext';

const PIPS = [0, 1, 2];
const STAGGER = 180; // ms offset between dots
const PULSE = 420; // ms per fade direction

export function RecordHeroTranscribing() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const anims = useRef(PIPS.map(() => new Animated.Value(0))).current;
  // null = not yet known; stays static until the async check resolves so Reduce
  // Motion users never see a brief pulse.
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (mounted) setReduceMotion(v);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion !== false) return;
    // Each dot pulses up then down; a leading delay staggers the start and a
    // trailing delay keeps every loop the same length so they stay in sync.
    const loops = anims.map((a, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * STAGGER),
          Animated.timing(a, { toValue: 1, duration: PULSE, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(a, { toValue: 0, duration: PULSE, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.delay((PIPS.length - 1 - i) * STAGGER),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => {
      loops.forEach((l) => l.stop());
      // Reset so a later restart (e.g. Reduce Motion toggled off again) begins
      // from the initial frame instead of a frozen mid-animation value.
      anims.forEach((a) => a.setValue(0));
    };
  }, [reduceMotion, anims]);

  const animated = reduceMotion === false;

  return (
    <View style={styles.recordContent}>
      <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>Listening back</Text>
      <Text style={styles.recordTitle}>Transcribing your entry</Text>
      <Text style={styles.recordSub}>A few moments while the words settle.</Text>
      {/* Decorative pulse — the "Transcribing your entry" text already conveys
          state to screen readers, so hide the dots from accessibility. */}
      <View style={styles.transcribingPips} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {PIPS.map((pip) => (
          <Animated.View
            key={pip}
            style={[
              styles.transcribingPip,
              animated
                ? {
                    opacity: anims[pip].interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }),
                    transform: [{ scale: anims[pip].interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.2] }) }],
                  }
                : { opacity: 0.6 },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    recordContent: {
      alignItems: 'center',
    },
    recordTitle: {
      fontFamily: Typography.title2.fontFamily,
      fontSize: 23,
      lineHeight: 28,
      color: c.textPrimary,
      textAlign: 'center',
      marginTop: 8,
      marginBottom: 18,
    },
    recordSub: {
      fontSize: 13.5,
      lineHeight: 19,
      color: c.textSecondary,
      textAlign: 'center',
      marginTop: 8,
    },
    transcribingPips: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      marginTop: 4,
    },
    transcribingPip: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: c.accent,
    },
  });
