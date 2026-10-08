import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import type { ImportProgress } from '../../services/journalImport/importProgress';
import type { PartSuggestion } from '../../supabase/journalImportMapper';
import { InlineError, SurfaceCard } from '../primitives';
import { ImportActionButton } from './ImportActionButton';
import { PartSuggestionCard } from './PartSuggestionCard';
import { IMPORT_COPY } from './journalImportCopy';

interface ImportProgressStepProps {
  progress: ImportProgress;
  suggestions: readonly PartSuggestion[];
  /** Part names by id, for an "adds to" suggestion. */
  partNames: Readonly<Record<string, string>>;
  busyId: string | null;
  errors: Readonly<Record<string, string>>;
  /** Let all of these go failed; the suggestions are still open. */
  letAllGoError: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onKeep: (suggestion: PartSuggestion, name?: string) => void;
  onDismiss: (suggestion: PartSuggestion) => void;
  onDismissAll: () => void;
}

const PHASE_TEXT = {
  reading: IMPORT_COPY.readingForParts,
  done: IMPORT_COPY.suggestionsDone,
  let_go: IMPORT_COPY.suggestionsLetGo,
  none: IMPORT_COPY.suggestionsNone,
  unreadable: IMPORT_COPY.suggestionsUnreadable,
} as const;

/**
 * Step three: the drain's progress (imports send no pushes, decision 017), then the parts
 * suggested from the past writing, each waiting for the person's Keep (decision 020).
 */
export function ImportProgressStep(props: ImportProgressStepProps) {
  const { colors, type } = useTheme();
  const { progress } = props;
  return (
    <View>
      <Text style={[type.sectionEyebrow, styles.eyebrow]}>{IMPORT_COPY.progressEyebrow}</Text>
      <SurfaceCard elevated={false} style={styles.summary}>
        <Text style={type.title3} accessibilityRole="header">
          {IMPORT_COPY.progressTitle}
        </Text>
        <Text style={[type.subheadline, styles.line]} accessibilityLiveRegion="polite">
          {IMPORT_COPY.progressLine(progress)}
        </Text>
        {progress.failed > 0 ? <Text style={[type.footnote, styles.line, { color: colors.errorText }]}>{IMPORT_COPY.failedLine(progress.failed)}</Text> : null}
        {progress.stalled > 0 ? <Text style={[type.footnote, styles.line]}>{IMPORT_COPY.stalledLine(progress.stalled)}</Text> : null}
        {!progress.entriesDone ? <Text style={[type.footnote, styles.line]}>{IMPORT_COPY.drainNote}</Text> : null}
        <View style={styles.actions}>
          <ImportActionButton label={IMPORT_COPY.refresh} onPress={props.onRefresh} busy={props.refreshing} />
        </View>
      </SurfaceCard>

      <Text style={[type.sectionEyebrow, styles.eyebrow]}>{IMPORT_COPY.suggestionsEyebrow}</Text>
      <Text style={[type.footnote, styles.line]}>{IMPORT_COPY.suggestionsHonesty}</Text>
      {progress.suggestions === 'ready' ? (
        <>
          {progress.stillReading ? <Text style={[type.footnote, styles.line]}>{IMPORT_COPY.stillReading}</Text> : null}
          {props.suggestions.map((suggestion) => (
            <PartSuggestionCard
              key={suggestion.id}
              suggestion={suggestion}
              existingPartName={suggestion.existingPartId ? props.partNames[suggestion.existingPartId] ?? null : null}
              busy={props.busyId === suggestion.id}
              error={props.errors[suggestion.id] ?? null}
              onKeep={(name) => props.onKeep(suggestion, name)}
              onDismiss={() => props.onDismiss(suggestion)}
            />
          ))}
          {props.letAllGoError ? <InlineError message={props.letAllGoError} style={styles.line} /> : null}
          <View style={styles.actions}>
            <ImportActionButton label={IMPORT_COPY.letAllGo} onPress={props.onDismissAll} disabled={props.busyId !== null} />
          </View>
        </>
      ) : (
        <Text style={[type.body, styles.phase]}>{PHASE_TEXT[progress.suggestions]}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { marginTop: Spacing.xl },
  summary: { marginTop: Spacing.sm, padding: Spacing.lg, borderRadius: Radius.lg },
  line: { marginTop: Spacing.xs },
  phase: { marginTop: Spacing.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.md },
});
