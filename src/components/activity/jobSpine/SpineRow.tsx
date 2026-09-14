import { View, Text, StyleSheet } from 'react-native';
import { PipelineJob, PipelineStage, StageStatus } from '../../../data/pipeline';
import { useTheme } from '../../../theme/ThemeContext';
import { FontFamilies } from '../../../design-tokens/typography';
import { Spacing } from '../../../design-tokens/spacing';
import { stageTone } from '../../../data/jobTones';
import { StageGlyph } from '../../StageGlyph';
import { GoodPartsIcon } from '../../GoodPartsIcon';
import { glyphStatusFor } from '../activityDetailUtils';
import { SubSteps } from './SubSteps';

interface SpineRowProps {
  stage: PipelineStage;
  status: StageStatus;
  isLast: boolean;
  job: PipelineJob;
  isRunning: boolean;
  stageBelowIsDone: boolean;
}

export function SpineRow({ stage, status, isLast, job, isRunning, stageBelowIsDone }: SpineRowProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const glyphStatus = glyphStatusFor(status, isRunning);

  return (
    <View>
      <View style={styles.spineRow}>
        <View style={styles.spineGlyphCol}>
          {status === 'failed' ? (
            <View style={[styles.failedCircle, { borderColor: colors.error }]}>
              <Text style={{ color: colors.error, fontFamily: FontFamilies.sansBold, fontWeight: '800', fontSize: 16 }}>!</Text>
            </View>
          ) : (
            <StageGlyph stage={stage} status={glyphStatus} size={38} />
          )}
        </View>
        <View style={[styles.copy, isLast ? styles.copyLast : styles.copyInner]}>
          <View style={styles.stageNameRow}>
            <Text style={[styles.stageName, status === 'upcoming' && styles.stageNameGhost]}>
              {stage.gentle}
            </Text>
            {/* GOO-438: the spinner is the meaningful "this stage is running"
                graphic paired with the stage name — accentText (WCAG 1.4.11
                needs 3:1 and accent was 2.37:1 on the light background). */}
            {status === 'active' && isRunning && (
              <GoodPartsIcon name="spinner" size={14} color={colors.accentText} style={styles.spinner} />
            )}
          </View>
          {status === 'active' && isRunning && <SubSteps stage={stage} job={job} />}
          {status === 'failed' && (
            <Text style={styles.failedNote}>
              This step didn't complete. Everything before it is saved.
            </Text>
          )}
        </View>
      </View>
      {!isLast && (
        <View style={[styles.connector, { marginLeft: 18, height: 38 }]}>
          <View
            style={[
              styles.connectorFill,
              {
                height: `${stageBelowIsDone ? 100 : 0}%` as `${number}%`,
                backgroundColor: stageTone(colors, stage.tone),
              },
            ]}
          />
        </View>
      )}
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    spineRow: { flexDirection: 'row', gap: Spacing.md },
    spineGlyphCol: { flexShrink: 0 },
    copy: { flex: 1 },
    copyInner: { paddingBottom: Spacing.lg },
    copyLast: { paddingBottom: Spacing.sm },
    stageNameRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
    },
    stageName: { fontFamily: FontFamilies.sansBold, fontWeight: '600', fontSize: 15.5, color: colors.textPrimary },
    stageNameGhost: { color: colors.textMuted },
    // GOO-438: same ink as the inline spinner icon above — a status graphic.
    spinner: { fontSize: 14, color: colors.accentText, fontFamily: FontFamilies.sansBold, fontWeight: '800' },
    failedCircle: {
      width: 38,
      height: 38,
      borderRadius: 19,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    failedNote: { marginTop: Spacing.sm, fontSize: 12.5, color: colors.errorText, lineHeight: 18 },
    connector: { width: 2, backgroundColor: colors.hairline, borderRadius: 2, overflow: 'hidden' },
    connectorFill: { width: 2, borderRadius: 2 },
  });
