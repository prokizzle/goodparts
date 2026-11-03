import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface SectionHeadProps {
  title: string;
  action?: string;
  /** The action's accessible name, when its short text does not say where it goes ("See all"
   *  reads as "See all entries"). Defaults to the action text. */
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function SectionHead({ title, action, actionLabel, onAction, style }: SectionHeadProps) {
  const { colors, type } = useTheme();
  return (
    <View style={[styles.sectionHead, style]}>
      <Text accessibilityRole="header" style={[type.sectionEyebrow, styles.title, { color: colors.textSecondary }]} numberOfLines={1}>
        {title}
      </Text>
      {action && onAction && <SectionLink label={action} accessibilityLabel={actionLabel} onPress={onAction} />}
    </View>
  );
}

interface SectionLinkProps {
  label: string;
  /** Defaults to the label. */
  accessibilityLabel?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

/** A section head's action link ("See all ›"), also for a link that has no head above it, so
 *  every such link on a screen looks the same. */
export function SectionLink({ label, accessibilityLabel, onPress, style }: SectionLinkProps) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.sectionAction, style]}
      activeOpacity={0.7}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
    >
      <Text style={[styles.sectionActionText, { color: colors.textSecondary }]}>{label}</Text>
      <GoodPartsIcon name="chevronRight" size={14} color={colors.textSecondary} />
    </TouchableOpacity>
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
