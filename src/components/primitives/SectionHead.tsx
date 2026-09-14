import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface SectionHeadProps {
  title: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function SectionHead({ title, action, onAction, style }: SectionHeadProps) {
  const { colors, type } = useTheme();
  return (
    <View style={[styles.sectionHead, style]}>
      <Text style={[type.sectionEyebrow, styles.title, { color: colors.textSecondary }]} numberOfLines={1}>
        {title}
      </Text>
      {action && onAction && (
        <TouchableOpacity
          onPress={onAction}
          style={styles.sectionAction}
          activeOpacity={0.7}
          accessibilityLabel={action}
          accessibilityRole="button"
        >
          <Text style={[styles.sectionActionText, { color: colors.textSecondary }]}>{action}</Text>
          <GoodPartsIcon name="chevronRight" size={14} color={colors.textSecondary} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHead: {
    paddingHorizontal: Spacing.screenHorizontal,
    paddingTop: Spacing.xxl,
    paddingBottom: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  title: { flexShrink: 1 },
  sectionAction: {
    minHeight: HitTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  sectionActionText: {
    fontFamily: FontFamilies.sansBold,
    fontSize: 13,
    fontWeight: '600',
  },
});
