import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { Tracking, Typography } from '../../design-tokens/typography';
import { hitSlopToReach, Radius } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { ActiveOpacity } from '../../design-tokens/interaction';

// Shared chrome for every settings sub-screen: themed background, a back
// chevron, a serif title, and a scroll body. Keeps the sub-screens consistent
// and theme-reactive without each re-implementing the header.
export function SettingsScreen({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <TouchableOpacity activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          hitSlop={BACK_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <GoodPartsIcon name="chevronLeft" size={34} color={colors.textSecondary} style={styles.chevron} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[type.title2, { color: colors.textPrimary }]}>{title}</Text>
          {subtitle ? (
            <Text style={[type.caption, { color: colors.textSecondary, marginTop: 2 }]}>{subtitle}</Text>
          ) : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 80 }}>{children}</ScrollView>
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
  const { colors } = useTheme();
  return <Text style={[styles.groupLabel, { color: colors.textSecondary }]}>{children.toUpperCase()}</Text>;
}

// GOO-439: the visual is the bare '‹' glyph — ~10pt of advance width at
// lineHeight 34, NOT the earlier "58×36" numbers, which had the old 12pt
// hand-rolled slop priced in. Width is underestimated so the slop errs large.
const BACK_SLOP = hitSlopToReach(10, 34);

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingBottom: 16 },
  chevron: { marginTop: -4 },
  card: { borderRadius: Radius.lg, overflow: 'hidden', borderWidth: 0.5, marginBottom: 18 },
  groupLabel: {
    fontFamily: Typography.captionBold.fontFamily,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: Tracking.eyebrow,
    paddingLeft: 4,
    marginBottom: 8,
    marginTop: 4,
  },
});
