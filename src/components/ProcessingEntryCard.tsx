import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { PipelineJob, stagesFor, jobProgress } from '../data/pipeline';
import { stageTone } from '../data/jobTones';
import { Radius, Shadow, Spacing } from '../design-tokens/spacing';
import { useTheme } from '../theme/ThemeContext';
import { WorkingIndicator } from './WorkingIndicator';
import { GoodPartsIcon } from './GoodPartsIcon';
import { PressableSurface } from './primitives';

interface Props {
  job: PipelineJob;
}

export function ProcessingEntryCard({ job }: Props) {
  const router = useRouter();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const isFailed = job.state === 'failed';
  const jobStages = stagesFor(job);
  const stage = jobStages[Math.min(Math.max(job.stageIndex, 0), jobStages.length - 1)] ?? jobStages[0];
  // stageTone, not stage.tone: the stage hexes are light-palette ink.
  const tone = isFailed ? colors.error : stageTone(colors, stage.tone);

  return (
    <PressableSurface
      onPress={() => router.push({ pathname: '/activity/[id]', params: { id: job.id } })}
      style={[styles.card, isFailed && styles.cardFailed]}
      elevated={false}
      accessibilityLabel={`Open background job: ${job.title}`}
    >
      <View style={styles.header}>
        <View style={styles.meta}>
          <Text style={[type.chipLabel, styles.hint]} numberOfLines={1}>
            {job.entryHint || 'Just now'}
          </Text>
          {/* GOO-438: the voice badge (11px!) and its '~' glyph are
              informational — accentText (accent was 2.67:1 on the card). */}
          {job.sub && (
            <View style={styles.voice}>
              <Text style={[type.chipLabel, { color: colors.accentText }]}>~</Text>
              <Text style={[type.chipLabel, { color: colors.accentText }]} numberOfLines={1}>
                {job.sub.replace('Voice · ', '')}
              </Text>
            </View>
          )}
        </View>
        <GoodPartsIcon name="chevronRight" size={16} color={colors.textMuted} />
      </View>
      <Text style={[styles.statusText, isFailed && styles.statusTextFailed]}>
        {isFailed
          ? 'This one is waiting on you before it can be read.'
          : 'Still gathering what came up in this entry...'}
      </Text>
      <WorkingIndicator job={job} tone={tone} />
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.round(jobProgress(job) * 100)}%` as `${number}%`, backgroundColor: tone }]} />
      </View>
    </PressableSurface>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  card: {
    padding: Spacing.cardPadding, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard,
    borderWidth: 1, borderColor: colors.hairline,
    ...Shadow.cardSubtle,
  },
  cardFailed: { borderColor: `${colors.error}33` },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md },
  meta: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flex: 1 },
  hint: { flexShrink: 1 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, flexShrink: 1 },
  statusText: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, fontStyle: 'italic', marginBottom: Spacing.md },
  statusTextFailed: { color: colors.textPrimary },
  progressTrack: {
    height: 4, borderRadius: 2, marginTop: Spacing.md,
    backgroundColor: colors.hairline, overflow: 'hidden',
  },
  progressFill: { height: 4, borderRadius: 2 },
});
