import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';

export interface SettingsRowProps {
  icon: string;
  title: string;
  subtitle?: string;
  value?: string;
  toggle?: boolean;
  destructive?: boolean;
  last?: boolean;
  badge?: string;
  onPress?: () => void;
}

export function SettingsRow({ icon, title, subtitle, value, toggle, destructive, last, badge, onPress }: SettingsRowProps) {
  return (
    <TouchableOpacity
      style={[styles.row, !last && styles.rowBorder]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
      disabled={!onPress && toggle === undefined}
    >
      <View style={styles.rowIcon}><Text style={{ fontSize: 14 }}>{icon}</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, destructive && { color: Colors.error }]}>{title}</Text>
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      {badge ? <View style={styles.badge}><Text style={styles.badgeText}>{badge}</Text></View> : null}
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      {toggle !== undefined ? (
        <View style={[styles.toggle, toggle && styles.toggleOn]}>
          <View style={[styles.toggleKnob, toggle && styles.toggleKnobOn]} />
        </View>
      ) : null}
      {onPress && toggle === undefined ? <Text style={styles.chevron}>›</Text> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  rowBorder: { borderBottomWidth: 0.5, borderBottomColor: Colors.hairline },
  rowIcon: { width: 30, height: 30, borderRadius: 8, backgroundColor: Colors.primary + '10', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: Typography.body.fontFamily, fontSize: 15, color: '#1A1A1A' },
  rowSubtitle: { fontFamily: Typography.caption.fontFamily, fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  rowValue: { fontFamily: Typography.caption.fontFamily, fontSize: 14, color: Colors.textSecondary },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: Colors.primary + '14' },
  badgeText: { fontFamily: Typography.captionBold.fontFamily, fontSize: 10, fontWeight: '600', color: Colors.primary, letterSpacing: 1 },
  chevron: { fontSize: 18, color: 'rgba(46,59,42,0.3)' },
  toggle: { width: 50, height: 30, borderRadius: 15, backgroundColor: 'rgba(120,120,128,0.18)' },
  toggleOn: { backgroundColor: Colors.primary },
  toggleKnob: { position: 'absolute', top: 2, left: 2, width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff' },
  toggleKnobOn: { left: 22 },
});
