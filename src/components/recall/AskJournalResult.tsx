import { Pressable, StyleSheet, Text, View } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import type { RecallCitation, RecallView } from '../../services/recallView';
import { CrisisResourcesPanel } from '../journal/CrisisResourcesCard';
import { InlineError } from '../primitives/InlineError';
import { pressableSurfaceStyle } from '../primitives/pressableSurfaceStyle';
import { RECALL_COPY } from './recallCopy';

interface AskJournalResultProps {
  view: RecallView;
  onRetry: () => void;
  onOpen: (citation: RecallCitation) => void;
}

/**
 * One recall outcome, as recallView decided it (GOO-788). Presentational: every choice about what
 * shows is made in recallView.ts. The answer is plain text; each citation is a link to the record
 * it cites. There is no share, copy or count anywhere here (decision 031).
 */
export function AskJournalResult({ view, onRetry, onOpen }: AskJournalResultProps) {
  const { colors, type } = useTheme();
  if (view.tone === 'failed') {
    return (
      <InlineError
        message={view.body}
        onRetry={view.showRetry ? onRetry : undefined}
        retryLabel={RECALL_COPY.failedRetry}
        style={styles.block}
      />
    );
  }
  return (
    <View style={styles.block}>
      <Text style={[type.body, { color: colors.textPrimary }]}>{view.body}</Text>
      {view.hint ? <Text style={[type.footnote, styles.hint, { color: colors.textSecondary }]}>{view.hint}</Text> : null}
      {view.citations.length > 0 ? (
        <View style={styles.citations}>
          <Text style={[type.subheadline, { color: colors.textSecondary }]} accessibilityRole="header">
            {RECALL_COPY.citationsHeading}
          </Text>
          <View style={styles.chips}>
            {view.citations.map((citation) => (
              <Pressable
                key={citation.id}
                onPress={() => onOpen(citation)}
                accessibilityRole="link"
                accessibilityLabel={citation.a11yLabel}
                style={pressableSurfaceStyle(colors, styles.chip, false)}
              >
                <Text style={[type.subheadline, { color: colors.accentText }]} numberOfLines={1}>
                  {citation.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      {view.showSupportResources ? <CrisisResourcesPanel /> : null}
      {view.notice ? (
        <Text style={[type.footnote, styles.notice, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
          {view.notice}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: Spacing.xxl },
  hint: { marginTop: Spacing.sm },
  notice: { marginTop: Spacing.lg },
  citations: { marginTop: Spacing.xl, gap: Spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: {
    minHeight: HitTarget,
    maxWidth: '100%',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.pill,
  },
});
