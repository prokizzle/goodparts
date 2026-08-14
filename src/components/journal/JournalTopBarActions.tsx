import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { IconButton } from '../primitives';
import type { ActivityControlMode } from '../navigation/activityDrawerState';
import { ProcessingRing } from './ProcessingRing';
import { activityBadgeCopy } from './journalTopBarSelectors';

interface JournalTopBarActionsProps {
  isPro: boolean;
  activityCount: number;
  inFlightCount: number;
  failedCount: number;
  activityMode: ActivityControlMode;
  onOpenPro: () => void;
  onOpenSettings: () => void;
  onOpenActivity: () => void;
}

export function JournalTopBarActions({
  isPro,
  activityCount,
  inFlightCount,
  failedCount,
  activityMode,
  onOpenPro,
  onOpenSettings,
  onOpenActivity,
}: JournalTopBarActionsProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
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
          <GoodPartsIcon name="sparkles" size={12} color={colors.accentDeep} />
          <Text style={styles.proPillText}>Pro</Text>
        </TouchableOpacity>
      )}
      <IconButton icon="gear" onPress={onOpenSettings} label="Settings" />
      <View style={styles.activityWrap}>
        {inFlightCount > 0 && <ProcessingRing />}
        <IconButton
          icon="activity"
          onPress={onOpenActivity}
          label={activityBadgeCopy(activityCount, inFlightCount, failedCount, activityMode)}
          expanded={activityMode === 'navigate' ? undefined : activityMode === 'expanded'}
        >
          {failedCount > 0 && (
            <View style={styles.iconBadge}>
              <Text style={styles.iconBadgeText}>{failedCount}</Text>
            </View>
          )}
        </IconButton>
      </View>
    </>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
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
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: colors.background,
    },
    iconBadgeText: {
      fontSize: 9,
      fontWeight: '700',
      // GOO-437: badge fill is accent — light in dark mode, so the on-fill ink
      // must flip with the palette (raw white was 2.17:1 there).
      color: colors.textOnPrimary,
    },
    proPill: {
      minHeight: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 11,
      borderRadius: 999,
      backgroundColor: `${colors.accent}22`,
    },
    proPillText: {
      fontFamily: type.captionBold.fontFamily,
      fontSize: 11,
      fontWeight: '700',
      color: colors.accentDeep,
    },
  });
