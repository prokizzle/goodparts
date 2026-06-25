import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { IconButton } from '../primitives';
import { ProcessingRing } from './ProcessingRing';
import { activityBadgeCopy } from './journalTopBarSelectors';

interface JournalTopBarActionsProps {
  isPro: boolean;
  activityCount: number;
  inFlightCount: number;
  failedCount: number;
  onOpenPro: () => void;
  onOpenSettings: () => void;
  onOpenActivity: () => void;
}

export function JournalTopBarActions({
  isPro,
  activityCount,
  inFlightCount,
  failedCount,
  onOpenPro,
  onOpenSettings,
  onOpenActivity,
}: JournalTopBarActionsProps) {
  return (
    <>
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
      <View style={styles.activityWrap}>
        {inFlightCount > 0 && <ProcessingRing />}
        <IconButton
          icon="activity"
          onPress={onOpenActivity}
          label={activityBadgeCopy(activityCount, inFlightCount, failedCount)}
        >
          {activityCount > 0 && (
            <View style={styles.iconBadge}>
              <Text style={styles.iconBadgeText}>{activityCount}</Text>
            </View>
          )}
        </IconButton>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  activityWrap: {
    alignItems: 'center',
    justifyContent: 'center',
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
