import { ReactNode } from 'react';
import {
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Colors, RoleKey, ROLES } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';
import { GoodPartsIcon, GoodPartsIconName } from './GoodPartsIcon';

interface SurfaceCardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  elevated?: boolean;
}

export function SurfaceCard({ children, style, elevated = true }: SurfaceCardProps) {
  return (
    <View style={[styles.surfaceCard, elevated && styles.surfaceCardElevated, style]}>
      {children}
    </View>
  );
}

interface PressableSurfaceProps extends SurfaceCardProps {
  onPress?: () => void;
  accessibilityLabel?: string;
}

export function PressableSurface({
  children,
  style,
  elevated = true,
  onPress,
  accessibilityLabel,
}: PressableSurfaceProps) {
  const surfaceStyle = [styles.surfaceCard, elevated && styles.surfaceCardElevated, style];

  if (!onPress) {
    return <View style={surfaceStyle}>{children}</View>;
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      style={surfaceStyle}
      activeOpacity={0.74}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
    >
      {children}
    </TouchableOpacity>
  );
}

interface IconButtonProps {
  icon: GoodPartsIconName;
  onPress: () => void;
  label: string;
  tone?: string;
  children?: ReactNode;
}

export function IconButton({ icon, onPress, label, tone = Colors.textSecondary, children }: IconButtonProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.iconButton}
      activeOpacity={0.7}
      accessibilityLabel={label}
      accessibilityRole="button"
    >
      <GoodPartsIcon name={icon} size={17} color={tone} />
      {children}
    </TouchableOpacity>
  );
}

interface LogoMarkProps {
  size?: number;
}

export function LogoMark({ size = 30 }: LogoMarkProps) {
  return (
    <View
      style={[
        styles.logoMark,
        { width: size, height: size, borderRadius: Math.round(size * 0.28) },
      ]}
    >
      <Text
        style={[
          styles.logoText,
          {
            fontSize: Math.round(size * 0.52),
            lineHeight: Math.round(size * 0.64),
          },
        ]}
      >
        g
      </Text>
    </View>
  );
}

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

interface PartChipProps {
  role?: RoleKey;
  label?: string;
  tone?: string;
  compact?: boolean;
}

export function PartChip({ role = 'unknown', label, tone, compact = false }: PartChipProps) {
  const roleInfo = ROLES[role] ?? ROLES.unknown;
  const chipTone = tone ?? roleInfo.color;
  return (
    <View
      style={[
        styles.partChip,
        compact && styles.partChipCompact,
        { backgroundColor: `${chipTone}24` },
      ]}
    >
      <View style={[styles.partChipDot, { backgroundColor: chipTone }]} />
      <Text
        style={[
          styles.partChipText,
          compact && styles.partChipTextCompact,
          { color: chipTone },
        ]}
        numberOfLines={1}
      >
        {label ?? roleInfo.label}
      </Text>
    </View>
  );
}

interface EmptyPromptProps {
  text: string;
  icon?: GoodPartsIconName;
  onPress: () => void;
}

export function EmptyPrompt({ text, icon = 'mic', onPress }: EmptyPromptProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.emptyPrompt}
      activeOpacity={0.74}
      accessibilityRole="button"
    >
      <GoodPartsIcon name={icon} size={15} color={Colors.textMuted} />
      <Text style={styles.emptyPromptText}>{text}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  surfaceCard: {
    borderRadius: 16,
    backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5,
    borderColor: Colors.hairline,
  },
  surfaceCardElevated: {
    shadowColor: '#2e3b2a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  iconButton: {
    position: 'relative',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.66)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0.5,
    borderColor: Colors.hairline,
  },
  logoMark: {
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.primaryDeep,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
  },
  logoText: {
    fontFamily: Typography.title2.fontFamily,
    color: Colors.textOnPrimary,
  },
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
  partChip: {
    minHeight: 24,
    maxWidth: 150,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  partChipCompact: {
    minHeight: 22,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  partChipDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  partChipText: {
    flexShrink: 1,
    fontFamily: Typography.captionBold.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  partChipTextCompact: {
    fontSize: 11,
  },
  emptyPrompt: {
    minHeight: 48,
    marginHorizontal: 18,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(46,59,42,0.16)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  emptyPromptText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.textSecondary,
  },
});
