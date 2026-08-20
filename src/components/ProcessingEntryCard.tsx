import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { PipelineJob, stagesFor, jobProgress } from '../data/pipeline';
import { Radius } from '../design-tokens/spacing';
import { FontFamilies, Tracking } from '../design-tokens/typography';
import { useTheme } from '../theme/ThemeContext';
import { WorkingIndicator } from './WorkingIndicator';
import { GoodPartsIcon } from './GoodPartsIcon';
import { PressableSurface } from './primitives';

interface Props {
  job: PipelineJob;
}

export function ProcessingEntryCard({ job }: Props) {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const isFailed = job.state === 'failed';
  const jobStages = stagesFor(job);
  const stage = jobStages[Math.min(Math.max(job.stageIndex, 0), jobStages.length - 1)] ?? jobStages[0];
  const tone = isFailed ? colors.error : stage.tone;

  return (
    <PressableSurface
      onPress={() => router.push({ pathname: '/activity/[id]', params: { id: job.id } })}
      style={[styles.card, isFailed && styles.cardFailed]}
      elevated={false}
      accessibilityLabel={`Open background job: ${job.title}`}
    >
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
          <Text style={styles.hint}>{job.entryHint || 'Just now'}</Text>
          {/* GOO-438: the voice badge (11px!) and its '~' glyph are
              informational — accentText (accent was 2.67:1 on the card). */}
          {job.sub && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Text style={{ fontSize: 11, color: colors.accentText }}>~</Text>
              <Text style={[styles.voiceBadge, { color: colors.accentText }]}>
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
    padding: 14, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard,
    borderWidth: 1, borderColor: colors.hairline,
    shadowColor: '#2e3b2a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 2,
  },
  cardFailed: { borderColor: 'rgba(196,91,74,0.2)' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  hint: { fontFamily: FontFamilies.sansBold, fontSize: 11.5, fontWeight: '600', color: colors.textMuted, letterSpacing: Tracking.subtle },
  voiceBadge: { fontFamily: FontFamilies.sansBold, fontSize: 11.5, fontWeight: '600' },
  statusText: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, fontStyle: 'italic', marginBottom: 10 },
  statusTextFailed: { color: colors.textPrimary },
  progressTrack: {
    height: 4, borderRadius: 2, marginTop: 10,
    backgroundColor: 'rgba(46,59,42,0.07)', overflow: 'hidden',
  },
  progressFill: { height: 4, borderRadius: 2 },
});
