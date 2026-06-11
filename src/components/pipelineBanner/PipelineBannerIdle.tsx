import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface Props {
  onPress: () => void;
}

export function PipelineBannerIdle({ onPress }: Props) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.idleRow} activeOpacity={0.7}>
      <View style={styles.idleCard}>
        <View style={styles.checkCircle}>
          <GoodPartsIcon name="check" size={18} color={Colors.success} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.idleTitle}>All settled</Text>
          <Text style={styles.idleSub}>Nothing is processing right now</Text>
        </View>
        <GoodPartsIcon name="chevronRight" size={18} color={Colors.textMuted} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  idleRow: { paddingHorizontal: 18, marginTop: 18 },
  idleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    padding: 16,
    borderRadius: 16,
    backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5,
    borderColor: Colors.hairline,
    shadowColor: '#2e3b2a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
  },
  checkCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(92,138,84,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  idleTitle: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 17,
    color: Colors.textPrimary,
    lineHeight: 22,
  },
  idleSub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
});
