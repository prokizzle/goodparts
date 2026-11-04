import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import type { GoodPartsIconName } from '../iconGlyphs';
import type { SettingsIconTint } from './settingsConfig';
import { stacksRowValue } from './settingsRowLayout';

export interface SettingsRowProps {
  icon?: GoodPartsIconName;
  iconColor?: SettingsIconTint;
  title: string;
  subtitle?: string;
  value?: string;
  toggle?: boolean;
  destructive?: boolean;
  last?: boolean;
  badge?: string;
  onPress?: () => void;
}

export function SettingsRow({ icon, iconColor, title, subtitle, value, toggle, destructive, last, badge, onPress }: SettingsRowProps) {
  const { colors, type } = useTheme();
  const tint = iconColor ? colors[iconColor] : colors.textSecondary;
  // At AX sizes the value moves under the title so the title keeps whole words.
  const stacked = stacksRowValue(useWindowDimensions().fontScale);
  const valueText = value ? (
    <Text style={[type.callout, !stacked && styles.rowValue, { color: colors.textSecondary }]} numberOfLines={stacked ? 2 : 1}>
      {value}
    </Text>
  ) : null;
  return (
    <TouchableOpacity
      style={[styles.row, !last && { borderBottomWidth: 0.5, borderBottomColor: colors.hairline }]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
      disabled={!onPress && toggle === undefined}
      // The toggle is a styled View pair, so without role + {checked} VoiceOver
      // reads only the row title with no on/off value.
      accessibilityRole={toggle !== undefined ? 'switch' : onPress ? 'button' : undefined}
      accessibilityState={{
        checked: toggle !== undefined ? toggle : undefined,
        disabled: !onPress && toggle === undefined,
      }}
    >
      {icon ? (
        <View style={[styles.rowIcon, { backgroundColor: tint + '1f' }]}>
          <GoodPartsIcon name={icon} size={15} color={tint} />
        </View>
      ) : null}
      <View style={styles.text}>
        {/* errorText, not error: the light `error` fill fails AA as text. */}
        <Text style={[type.subheadline, { color: destructive ? colors.errorText : colors.textPrimary }]}>{title}</Text>
        {subtitle ? (
          <Text style={[type.caption, styles.rowSubtitle, { color: colors.textSecondary }]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
        {stacked ? valueText : null}
      </View>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: colors.primary + '14' }]}>
          <Text style={[type.badgeLabel, { color: colors.primary }]}>{badge}</Text>
        </View>
      ) : null}
      {stacked ? null : valueText}
      {toggle !== undefined ? (
        <View style={[styles.toggle, { backgroundColor: toggle ? colors.primary : colors.switchTrackOff }]}>
          <View style={[styles.toggleKnob, { backgroundColor: colors.switchThumb }, toggle && styles.toggleKnobOn]} />
        </View>
      ) : null}
      {onPress && toggle === undefined ? <GoodPartsIcon name="chevronRight" size={18} color={colors.textMuted} /> : null}
    </TouchableOpacity>
  );
}

// Switch geometry: a 50x30 track holding a 26pt knob inset 2pt.
const TRACK_WIDTH = 50;
const TRACK_HEIGHT = 30;
const KNOB_INSET = 2;
const KNOB_SIZE = TRACK_HEIGHT - KNOB_INSET * 2;
const ICON_TILE = 30;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    minHeight: HitTarget,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  rowIcon: { width: ICON_TILE, height: ICON_TILE, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  rowSubtitle: { marginTop: Spacing.xs },
  rowValue: { flexShrink: 1 },
  badge: { paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, borderRadius: Radius.sm },
  toggle: { width: TRACK_WIDTH, height: TRACK_HEIGHT, borderRadius: TRACK_HEIGHT / 2 },
  toggleKnob: {
    position: 'absolute',
    top: KNOB_INSET,
    left: KNOB_INSET,
    width: KNOB_SIZE,
    height: KNOB_SIZE,
    borderRadius: KNOB_SIZE / 2,
  },
  toggleKnobOn: { left: TRACK_WIDTH - KNOB_SIZE - KNOB_INSET },
});
