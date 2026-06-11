import { StyleSheet, View } from 'react-native';
import { LogoMark } from '../primitives';
import { JournalTopBarActions } from './JournalTopBarActions';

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
      <JournalTopBarActions
        isPro={isPro}
        activityCount={activityCount}
        inFlightCount={inFlightCount}
        failedCount={failedCount}
        onOpenPro={onOpenPro}
        onOpenSettings={onOpenSettings}
        onOpenActivity={onOpenActivity}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  homeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
});
