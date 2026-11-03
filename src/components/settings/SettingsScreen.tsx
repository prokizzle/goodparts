import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, type StyleProp, type ViewStyle, type ScrollViewInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { hitSlopToReach, Radius, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { ActiveOpacity } from '../../design-tokens/interaction';

// Shared chrome for every settings sub-screen: themed background, a back
// chevron, a serif title, and a scroll body. Keeps the sub-screens consistent
// and theme-reactive without each re-implementing the header.
export function SettingsScreen({
  title,
  subtitle,
  children,
  scrollRef,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  /** For a screen that must bring something into view itself, such as a receipt above the fold. */
  scrollRef?: React.Ref<ScrollViewInstance>;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + Spacing.sm }]}>
        <TouchableOpacity activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          hitSlop={BACK_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <GoodPartsIcon name="chevronLeft" size={34} color={colors.textSecondary} style={styles.chevron} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={[type.title2, { color: colors.textPrimary }]}>{title}</Text>
          {subtitle ? (
            <Text style={[type.caption, styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>
          ) : null}
        </View>
      </View>
      {/* Bottom clearance rides the safe-area inset so the last card clears the home indicator. */}
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + Spacing.xxxl * 2 }]}>
        {children}
      </ScrollView>
    </View>
  );
}

// A rounded, hairline-bordered card matching the main settings screen.
export function SettingsCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surfaceCard, borderColor: colors.hairline },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SettingsGroupLabel({ children }: { children: string }) {
  const { colors, type } = useTheme();
  return (
    <Text style={[type.microEyebrow, styles.groupLabel, { color: colors.textSecondary }]}>
      {children.toUpperCase()}
    </Text>
  );
}

// GOO-439: the visual is the bare '‹' glyph — ~10pt of advance width at
// lineHeight 34, NOT the earlier "58×36" numbers, which had the old 12pt
// hand-rolled slop priced in. Width is underestimated so the slop errs large.
const BACK_SLOP = hitSlopToReach(10, 34);

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.screenHorizontal, paddingBottom: Spacing.lg },
  // Optical nudge: the '‹' glyph sits low in its 34pt line box.
  chevron: { marginTop: -Spacing.xs },
  subtitle: { marginTop: Spacing.xs },
  body: { paddingHorizontal: Spacing.screenHorizontal },
  card: { borderRadius: Radius.lg, overflow: 'hidden', borderWidth: 0.5, marginBottom: Spacing.lg },
  groupLabel: {
    paddingLeft: Spacing.xs,
    marginBottom: Spacing.sm,
    marginTop: Spacing.xs,
  },
});
