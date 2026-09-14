import { View, Text, StyleSheet } from 'react-native';
import { JobType, PipelineJob } from '../../data/pipeline';
import { jobTypeTone } from '../../data/jobTones';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { TYPE_ICONS } from './activityDetailUtils';
import { Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';

interface JobHeroProps {
  job: PipelineJob;
  /** Only the label is read; the tone is resolved from the theme by job type. */
  typeInfo: { label: string };
}

export function JobHero({ job, typeInfo }: JobHeroProps) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.heroRow}>
      <JobTypeBadge type={job.type} tone={jobTypeTone(colors, job.type)} size={48} />
      <View style={styles.copy}>
        <Text style={[type.captionBoldTracked, { color: colors.textSecondary }]} numberOfLines={1}>
          {typeInfo.label}
        </Text>
        <Text style={[type.title2, styles.heroTitle, { color: colors.textPrimary }]} numberOfLines={3}>
          {job.title}
        </Text>
      </View>
    </View>
  );
}

interface JobTypeBadgeProps {
  type: JobType;
  tone: string;
  size?: number;
}

export function JobTypeBadge({ type, tone, size = 40 }: JobTypeBadgeProps) {
  return (
    <View
      style={[
        styles.typeBadge,
        {
          width: size,
          height: size,
          borderRadius: size * 0.3,
          backgroundColor: `${tone}18`,
          // Border follows the badge's own tone (0x42 ≈ 26%), not a fixed accent.
          borderColor: `${tone}42`,
        },
      ]}
    >
      <GoodPartsIcon name={TYPE_ICONS[type]} size={size * 0.44} color={tone} />
    </View>
  );
}

const styles = StyleSheet.create({
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  copy: { flex: 1 },
  heroTitle: {
    marginTop: Spacing.xs,
  },
  typeBadge: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});
