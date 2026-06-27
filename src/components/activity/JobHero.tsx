import { View, Text, StyleSheet } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { JobType, PipelineJob } from '../../data/pipeline';
import { TYPE_ICONS } from './activityDetailUtils';
import { useTheme } from '../../theme/ThemeContext';

interface JobHeroProps {
  job: PipelineJob;
  typeInfo: { label: string; tone: string };
}

export function JobHero({ job, typeInfo }: JobHeroProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.heroRow}>
      <JobTypeBadge type={job.type} tone={typeInfo.tone} size={48} />
      <View style={{ flex: 1 }}>
        <Text style={[Typography.sectionEyebrow, styles.eyebrow]}>
          {typeInfo.label}
        </Text>
        <Text style={[styles.heroTitle, { color: colors.textPrimary }]}>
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
        },
      ]}
    >
      <Text style={[styles.typeIcon, { fontSize: size * 0.44, color: tone }]}>
        {TYPE_ICONS[type]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    marginBottom: 14,
  },
  eyebrow: {
    textTransform: 'none',
    letterSpacing: 0.3,
  },
  heroTitle: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 22,
    lineHeight: 26,
    marginTop: 3,
  },
  typeBadge: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(196,149,106,0.26)',
  },
  typeIcon: { fontWeight: '800' },
});
