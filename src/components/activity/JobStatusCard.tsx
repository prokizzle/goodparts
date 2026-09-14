import { View, Text } from 'react-native';
import { PipelineJob, PipelineStage, jobProgress, elapsedText } from '../../data/pipeline';
import { StageGlyph } from '../StageGlyph';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { statusTone, headlineStatus, headlineSubtext } from './activityDetailUtils';
import { makeStyles } from './JobStatusCard.styles';
import { useTheme } from '../../theme/ThemeContext';
import { FontFamilies } from '../../design-tokens/typography';

interface JobStatusCardProps {
  job: PipelineJob;
  stage: PipelineStage;
}

export function JobStatusCard({ job, stage }: JobStatusCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const isRunning = job.state === 'running';
  const tone = statusTone(colors, job.state, stage.tone);

  const headStatus = headlineStatus(job.state, stage.gentle);
  const headSub = headlineSubtext({
    state: job.state,
    failedStage: job.failedStage,
    stageGentle: stage.gentle,
    finishedAt: job.finishedAt,
    stageSub: stage.sub,
    subIndex: job.subIndex,
  });

  const showProgressBar = isRunning || job.state === 'queued' || job.state === 'paused';

  return (
    <View style={styles.statusCard}>
      <View style={styles.statusRow}>
        {isRunning ? (
          <StageGlyph stage={stage} status="active" size={42} />
        ) : (
          <View style={[styles.statusIcon, { backgroundColor: `${tone}1c`, borderColor: `${tone}55`, borderWidth: 1 }]}>
            {job.state === 'failed' ? (
              // GOO-502: bare fontWeight falls back to the system font; pair with the bold face.
              <Text style={{ fontFamily: FontFamilies.sansBold, fontSize: 20, color: tone, fontWeight: '800' }}>!</Text>
            ) : (
              <GoodPartsIcon name={job.state === 'done' ? 'check' : 'spinner'} size={20} color={tone} />
            )}
          </View>
        )}
        <View style={styles.copy}>
          <View style={styles.headlineRow}>
            <Text style={styles.statusHeadline} numberOfLines={2}>{headStatus}</Text>
            {isRunning && <Text style={styles.statusPct}>{Math.round(jobProgress(job) * 100)}%</Text>}
          </View>
          <Text style={styles.statusSub} numberOfLines={2}>{headSub}</Text>
        </View>
        {isRunning && job.startedAt && (
          <View style={styles.elapsedBlock}>
            <Text style={styles.elapsedLabel}>elapsed</Text>
            <Text style={styles.elapsedValue}>{elapsedText(job.startedAt)}</Text>
          </View>
        )}
      </View>
      {showProgressBar && (
        <View style={styles.overallTrack}>
          <View
            style={[styles.overallFill, {
              width: `${Math.round(jobProgress(job) * 100)}%` as `${number}%`,
              backgroundColor: tone,
            }]}
          />
        </View>
      )}
    </View>
  );
}
