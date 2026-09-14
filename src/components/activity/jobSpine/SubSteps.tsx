import { View, Text, StyleSheet } from 'react-native';
import { PipelineJob, PipelineStage } from '../../../data/pipeline';
import { stageTone } from '../../../data/jobTones';
import { useTheme } from '../../../theme/ThemeContext';
import { FontFamilies } from '../../../design-tokens/typography';
import { Spacing } from '../../../design-tokens/spacing';
import { GoodPartsIcon } from '../../GoodPartsIcon';

interface SubStepsProps {
  stage: PipelineStage;
  job: PipelineJob;
}

export function SubSteps({ stage, job }: SubStepsProps) {
  const { colors } = useTheme();
  const tone = stageTone(colors, stage.tone);
  const clampedActive = Math.min(Math.max(job.subIndex, 0), Math.max(stage.sub.length - 1, 0));
  return (
    <View style={styles.subSteps}>
      {stage.sub.map((sub, si) => {
        const subDone = si < clampedActive;
        const subActive = si === clampedActive;
        return (
          <View key={sub} style={[styles.subStep, si > clampedActive && styles.subStepUpcoming]}>
            {subDone ? (
              <GoodPartsIcon name="check" size={12} color={colors.textMuted} style={styles.subDot} />
            ) : (
              <Text style={[styles.subDot, { color: subActive ? tone : colors.textMuted }]}>·</Text>
            )}
            <Text
              style={[
                styles.subText,
                { color: colors.textSecondary },
                subActive && { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textPrimary },
              ]}
            >
              {sub}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  subSteps: { marginTop: Spacing.sm, gap: Spacing.xs },
  subStep: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  subStepUpcoming: { opacity: 0.4 },
  subDot: { width: 13, textAlign: 'center', fontFamily: FontFamilies.sansBold, fontWeight: '800', fontSize: 12 },
  subText: { fontSize: 12.5, lineHeight: 18 },
});
