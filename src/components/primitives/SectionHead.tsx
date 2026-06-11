import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface SectionHeadProps {
  title: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function SectionHead({ title, action, onAction, style }: SectionHeadProps) {
  return (
    <View style={[styles.sectionHead, style]}>
      <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>{title}</Text>
      {action && onAction && (
        <TouchableOpacity
          onPress={onAction}
          style={styles.sectionAction}
          activeOpacity={0.7}
          accessibilityLabel={action}
          accessibilityRole="button"
        >
          <Text style={styles.sectionActionText}>{action}</Text>
          <GoodPartsIcon name="chevronRight" size={14} color={Colors.textSecondary} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHead: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionAction: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sectionActionText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
});
