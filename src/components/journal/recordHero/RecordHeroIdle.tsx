import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../../design-tokens/colors';
import { Typography } from '../../../design-tokens/typography';
import { GoodPartsIcon } from '../../GoodPartsIcon';

interface RecordHeroIdleProps {
  onPress: () => void;
}

export function RecordHeroIdle({ onPress }: RecordHeroIdleProps) {
  return (
    <View style={styles.recordContent}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>
        What's here right now?
      </Text>
      <Text style={styles.recordTitle}>Speak freely.{'\n'}I'll listen.</Text>
      <TouchableOpacity
        onPress={onPress}
        style={styles.recordOrb}
        activeOpacity={0.86}
        accessibilityLabel="Start recording"
        accessibilityRole="button"
      >
        <GoodPartsIcon name="micFill" size={32} color={Colors.white} />
      </TouchableOpacity>
      <View style={styles.typeHint}>
        <GoodPartsIcon name="pencil" size={13} color={Colors.textSecondary} />
        <Text style={styles.typeHintText}>type support coming soon</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  recordContent: {
    alignItems: 'center',
  },
  recordTitle: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 23,
    lineHeight: 28,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 18,
  },
  recordOrb: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Colors.accentDeep,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.accentDeep,
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
  },
  typeHint: {
    minHeight: 32,
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  typeHintText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
});
