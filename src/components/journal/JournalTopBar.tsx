import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { IconButton, LogoMark } from '../GoodPartsPrimitives';

interface JournalTopBarProps {
  isPro: boolean;
  activityCount: number;
  inFlightCount: number;
  failedCount: number;
  onOpenPro: () => void;
  onOpenSettings: () => void;
  onOpenActivity: () => void;
}

export function JournalTopBar({
  isPro,
  activityCount,
  inFlightCount,
  failedCount,
  onOpenPro,
  onOpenSettings,
  onOpenActivity,
}: JournalTopBarProps) {
  return (
    <View style={styles.homeHeader}>
      <LogoMark />
      <View style={{ flex: 1 }} />
      {!isPro && (
        <TouchableOpacity
          onPress={onOpenPro}
          style={styles.proPill}
          activeOpacity={0.7}
          accessibilityLabel="Open GoodParts Pro"
          accessibilityRole="button"
        >
          <GoodPartsIcon name="sparkles" size={12} color={Colors.accentDeep} />
          <Text style={styles.proPillText}>Pro</Text>
        </TouchableOpacity>
      )}
      <IconButton icon="gear" onPress={onOpenSettings} label="Settings" />
      <IconButton
        icon="activity"
        onPress={onOpenActivity}
        label={activityLabel(activityCount, inFlightCount, failedCount)}
      >
        {activityCount > 0 && (
          <View style={styles.iconBadge}>
            <Text style={styles.iconBadgeText}>{activityCount}</Text>
          </View>
        )}
      </IconButton>
    </View>
  );
}

function activityLabel(activityCount: number, inFlightCount: number, failedCount: number): string {
  if (activityCount === 0) return 'Activity';
  const parts: string[] = [];
  if (inFlightCount > 0) parts.push(`${inFlightCount} in progress`);
  if (failedCount > 0) parts.push(`${failedCount} ${failedCount === 1 ? 'needs' : 'need'} attention`);
  return `Activity, ${parts.join(', ')}`;
}

const styles = StyleSheet.create({
  homeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  iconBadge: {
    position: 'absolute',
    top: -1,
    right: -1,
    minWidth: 17,
    height: 17,
    borderRadius: 999,
    paddingHorizontal: 4,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: Colors.background,
  },
  iconBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: Colors.white,
  },
  proPill: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: `${Colors.accent}22`,
  },
  proPillText: {
    fontFamily: Typography.captionBold.fontFamily,
    fontSize: 11,
    fontWeight: '700',
    color: Colors.accentDeep,
  },
});
