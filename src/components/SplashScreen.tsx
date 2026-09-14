import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import type { ThemeColors } from '../design-tokens/colors';
import { Motion } from '../design-tokens/motion';
import { Radius, Spacing } from '../design-tokens/spacing';
import { Typography } from '../design-tokens/typography';
import { useReduceMotionLive } from '../hooks/useReduceMotionLive';
import { useTheme } from '../theme/ThemeContext';

// The launch moment: GoodParts' signature "constellation of parts" (echoing the
// onboarding welcome) settles into a system around a warm central core, then the
// wordmark + tagline rise. Calm and unhurried — the tone of the whole app. Uses
// only the built-in Animated API (no reanimated/moti); hands off seamlessly from
// the native cream splash since it opens on the same background color.

// Palette roles, not fixed hexes, so the dots follow the theme; each is a distinct
// hue family so they still read as separate "parts". Positions are absolute within
// the constellation box; `delay` staggers the entrance.
const DOTS: readonly { tone: keyof ThemeColors; size: number; top: number; left: number; delay: number }[] = [
  { tone: 'accent', size: 30, top: 30, left: 78, delay: 120 },
  { tone: 'secondary', size: 22, top: 96, left: 168, delay: 260 },
  { tone: 'error', size: 18, top: 74, left: 34, delay: 200 },
  { tone: 'exile', size: 26, top: 150, left: 122, delay: 340 },
  { tone: 'primary', size: 20, top: 134, left: 200, delay: 300 },
  { tone: 'accentDeep', size: 15, top: 36, left: 196, delay: 380 },
];

const CORE_DELAY = 240;
const WORD_DELAY = 720;
const TAG_DELAY = 980;

export function SplashScreen() {
  const { colors, type } = useTheme();
  const reduceMotion = useReduceMotionLive();
  const dots = useRef(DOTS.map(() => new Animated.Value(0))).current;
  const core = useRef(new Animated.Value(0)).current;
  const word = useRef(new Animated.Value(0)).current;
  const tag = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const all = [...dots, core, word, tag];
    // Reduce Motion: jump straight to the settled frame. While the check is
    // pending (null) nothing moves, so a Reduce Motion user never sees a flash.
    if (reduceMotion === true) {
      all.forEach((v) => v.setValue(1));
      return;
    }
    if (reduceMotion !== false) return;

    const anim = (v: Animated.Value, delay: number) =>
      Animated.timing(v, { toValue: 1, duration: Motion.gentle, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });

    const entrance = Animated.parallel([
      ...dots.map((v, i) => anim(v, DOTS[i].delay)),
      anim(core, CORE_DELAY),
      anim(word, WORD_DELAY),
      anim(tag, TAG_DELAY),
    ]);
    entrance.start();
    return () => entrance.stop();
  }, [reduceMotion, dots, core, word, tag]);

  const rise = (v: Animated.Value, from: number) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }],
  });

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.constellation}>
        {DOTS.map((d, i) => (
          <Animated.View
            key={d.tone}
            style={[
              styles.dot,
              {
                width: d.size,
                height: d.size,
                top: d.top,
                left: d.left,
                backgroundColor: colors[d.tone],
                opacity: dots[i].interpolate({ inputRange: [0, 1], outputRange: [0, 0.72] }),
                transform: [
                  { scale: dots[i].interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
                  { translateY: dots[i].interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
                ],
              },
            ]}
          />
        ))}
        <Animated.View
          style={[
            styles.core,
            {
              backgroundColor: colors.accent,
              opacity: core,
              transform: [{ scale: core.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
            },
          ]}
        >
          <Text style={[styles.coreText, { color: colors.textOnPrimary }]}>g</Text>
        </Animated.View>
      </View>

      {/* GOO-438: the 'Parts' half of the wordmark stays on `accent` — this is
          the brand LOGOTYPE, explicitly exempt from contrast minimums
          (WCAG 1.4.3 "text that is part of a logo or brand name"). Do not
          "re-fix" to accentText. */}
      <Animated.Text style={[type.display, styles.wordmark, { color: colors.textPrimary }, rise(word, 12)]}>
        Good<Text style={{ color: colors.accent }}>Parts</Text>
      </Animated.Text>
      <Animated.Text style={[type.subheadline, styles.tagline, { color: colors.textSecondary }, rise(tag, 10)]}>
        You are many parts.
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xxxl },
  constellation: { width: 244, height: 196, marginBottom: Spacing.xxxl },
  dot: { position: 'absolute', borderRadius: Radius.pill },
  core: {
    position: 'absolute',
    left: 96,
    top: 78,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coreText: { fontFamily: Typography.title2.fontFamily, fontSize: 26, lineHeight: 32 },
  // GOO-443: fontSize override owns its lineHeight too — inheriting the
  // SCALED display line box put a 40pt face in a 34.2pt box at the small step.
  wordmark: { textAlign: 'center', fontSize: 40, lineHeight: 50 },
  tagline: { textAlign: 'center', marginTop: Spacing.md },
});
