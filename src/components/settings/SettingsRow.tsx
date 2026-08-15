import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../design-tokens/spacing';
import { Typography, Tracking } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import type { GoodPartsIconName } from '../iconGlyphs';
import type { SettingsIconTint } from './settingsConfig';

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
  const { colors } = useTheme();
  const tint = iconColor ? colors[iconColor] : colors.textSecondary;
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
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, { color: destructive ? colors.error : colors.textPrimary }]}>{title}</Text>
        {subtitle ? <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{subtitle}</Text> : null}
      </View>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: colors.primary + '14' }]}>
          <Text style={[styles.badgeText, { color: colors.primary }]}>{badge}</Text>
        </View>
      ) : null}
      {value ? <Text style={[styles.rowValue, { color: colors.textSecondary }]}>{value}</Text> : null}
      {toggle !== undefined ? (
        <View style={[styles.toggle, { backgroundColor: toggle ? colors.primary : 'rgba(120,120,128,0.18)' }]}>
          <View style={[styles.toggleKnob, toggle && styles.toggleKnobOn]} />
        </View>
      ) : null}
      {onPress && toggle === undefined ? <GoodPartsIcon name="chevronRight" size={18} color={colors.textMuted} /> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  rowIcon: { width: 30, height: 30, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: Typography.body.fontFamily, fontSize: 15 },
  rowSubtitle: { fontFamily: Typography.caption.fontFamily, fontSize: 12, marginTop: 2 },
  rowValue: { fontFamily: Typography.caption.fontFamily, fontSize: 14 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  badgeText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 10, fontWeight: '600', letterSpacing: Tracking.wide },
  toggle: { width: 50, height: 30, borderRadius: 15 },
  toggleKnob: { position: 'absolute', top: 2, left: 2, width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff' },
  toggleKnobOn: { left: 22 },
});
