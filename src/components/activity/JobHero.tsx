import { View, Text, StyleSheet } from 'react-native';
import { JobType, PipelineJob } from '../../data/pipeline';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { TYPE_ICONS } from './activityDetailUtils';
import { Tracking } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

interface JobHeroProps {
  job: PipelineJob;
  typeInfo: { label: string; tone: string };
}

export function JobHero({ job, typeInfo }: JobHeroProps) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.heroRow}>
      <JobTypeBadge type={job.type} tone={typeInfo.tone} size={48} />
      <View style={{ flex: 1 }}>
        <Text style={[type.sectionEyebrow, styles.eyebrow]}>
          {typeInfo.label}
        </Text>
        <Text
          style={[
            styles.heroTitle,
            { fontFamily: type.title2.fontFamily, color: colors.textPrimary },
          ]}
        >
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
      <GoodPartsIcon name={TYPE_ICONS[type]} size={size * 0.44} color={tone} />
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
    letterSpacing: Tracking.subtle,
  },
  heroTitle: {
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
});
