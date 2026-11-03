import { memo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { includedNumbers, type ImportReview, type ReviewedEntryStatus } from '../../services/journalImport/importReview';
import { InlineError, SurfaceCard } from '../primitives';
import { CrisisResourcesCard } from '../journal/CrisisResourcesCard';
import { ImportActionButton } from './ImportActionButton';
import { CollectionGrantNote } from '../consent/CollectionGrantNote';
import type { CollectionGrantStatus } from '../../services/collectionGrant';
import {
  IMPORT_COPY,
  importDateLabel,
  importDateRangeLabel,
  importEntryToggleLabel,
  importNoteText,
  importProblemText,
  importSnippet,
} from './journalImportCopy';

interface ImportReviewStepProps {
  review: ImportReview;
  /**
   * The collection grant (GOO-918), null until first read. Confirm stays inert until 'granted';
   * the parsed import stays on the phone meanwhile.
   */
  grantStatus: CollectionGrantStatus | null;
  sending: boolean;
  refusalMessage: string | null;
  onRetry?: () => void;
  onToggleEntry: (sourceIndex: number) => void;
  onConfirm: () => void;
  onStartOver: () => void;
  /** Re-reads the grant when the note says one landed (its own Try again included). */
  onGranted: () => void;
}

interface EntryRowProps {
  sourceIndex: number;
  text: string;
  occurredAt: string | null;
  status: ReviewedEntryStatus;
  number: number | null;
  locked: boolean;
  onToggleEntry: (sourceIndex: number) => void;
}

/**
 * Primitive props and memo (goodparts-bs5, PERF-11): the review is rebuilt on every tap with a
 * new object per entry, so a tap now re-renders only the rows whose status or number moved.
 */
const EntryRow = memo(function EntryRow({ sourceIndex, text, occurredAt, status, number, locked, onToggleEntry }: EntryRowProps) {
  const { colors, type } = useTheme();
  const included = status === 'included';
  const action = status === 'left_out' ? IMPORT_COPY.putBack : IMPORT_COPY.leaveOut;
  const date = importDateLabel(occurredAt);
  return (
    <View style={[styles.entry, { borderTopColor: colors.hairline }]}>
      <View style={styles.entryText}>
        <Text style={[type.captionBold, { color: included ? colors.textSecondary : colors.textMuted }]}>
          {number !== null ? `${number}. ${date}` : date}
        </Text>
        <Text style={[type.footnote, { color: included ? colors.textPrimary : colors.textMuted }]} numberOfLines={2}>
          {importSnippet(text)}
        </Text>
      </View>
      {status === 'over_limit' ? (
        <Text style={[type.caption, styles.entryAction]}>{IMPORT_COPY.overLimit}</Text>
      ) : (
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={locked ? undefined : () => onToggleEntry(sourceIndex)}
          accessibilityRole="button"
          // The visible number and snippet go in too: undated or same-day entries would otherwise
          // all read "Leave out: Undated".
          accessibilityLabel={importEntryToggleLabel(action, number, date, text)}
          accessibilityState={{ disabled: locked }}
          style={styles.toggle}
        >
          <Text style={[type.captionBold, { color: colors.accentText }]}>{action}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
});

/**
 * Step two, decision 017's open question answered: everything that would be sent, before anything
 * is. Counts, dates, every note about what was dropped or assumed, and each entry with a way to
 * leave it out. A failed or partial read is said so, never shown as ready.
 */
export function ImportReviewStep(props: ImportReviewStepProps) {
  const { colors, type } = useTheme();
  const { review } = props;
  const ready = review.kind === 'ready';
  const range = ready ? importDateRangeLabel(review.dateRange) : null;
  const included = review.available.filter((e) => e.status === 'included');
  const numbers = includedNumbers(review.available);
  return (
    <View>
      <Text style={[type.sectionEyebrow, styles.eyebrow]}>{IMPORT_COPY.reviewEyebrow}</Text>
      {ready ? (
        <SurfaceCard elevated={false} style={styles.summary}>
          <Text style={type.title3} accessibilityRole="header">
            {IMPORT_COPY.reviewTitle(review.count)}
          </Text>
          {range ? <Text style={[type.subheadline, styles.line]}>{range}</Text> : null}
          {review.undatedCount > 0 ? <Text style={[type.footnote, styles.line]}>{IMPORT_COPY.undated(review.undatedCount)}</Text> : null}
          {review.leftOutCount > 0 ? <Text style={[type.footnote, styles.line]}>{IMPORT_COPY.leftOutByYou(review.leftOutCount)}</Text> : null}
          {review.partial ? <Text style={[type.footnote, styles.line, { color: colors.errorText }]}>{IMPORT_COPY.partial}</Text> : null}
        </SurfaceCard>
      ) : (
        <InlineError message={importProblemText(review.reason)} style={styles.line} />
      )}

      {review.notes.length > 0 ? (
        <View style={styles.section}>
          <Text style={[type.sectionEyebrow, styles.eyebrow]}>{IMPORT_COPY.notesTitle}</Text>
          {review.notes.map((note) => (
            <Text key={note.code} style={[type.footnote, styles.note, { color: colors.textPrimary }]}>
              {importNoteText(note.code, note.count)}
            </Text>
          ))}
        </View>
      ) : null}

      {/* Imported writing gets the crisis resources a typed entry would (GOO-760). */}
      <CrisisResourcesCard texts={included.map((e) => e.text)} />

      {review.available.length > 0 ? (
        <View style={styles.section}>
          <Text style={[type.sectionEyebrow, styles.eyebrow]}>{IMPORT_COPY.entriesTitle}</Text>
          {review.available.map((entry) => (
            <EntryRow
              key={entry.sourceIndex}
              sourceIndex={entry.sourceIndex}
              text={entry.text}
              occurredAt={entry.occurredAt}
              status={entry.status}
              number={numbers.get(entry.sourceIndex) ?? null}
              locked={props.sending}
              onToggleEntry={props.onToggleEntry}
            />
          ))}
        </View>
      ) : null}

      {/* Only beside a Confirm: a failed read sends nothing, so asking for the grant would nudge toward consent that does nothing. */}
      {ready && props.grantStatus ? <CollectionGrantNote status={props.grantStatus} onGranted={props.onGranted} /> : null}
      {props.refusalMessage ? <InlineError message={props.refusalMessage} onRetry={props.onRetry} style={styles.line} /> : null}

      <View style={styles.actions}>
        {ready ? (
          <ImportActionButton
            tone="primary"
            label={props.sending ? IMPORT_COPY.sending : IMPORT_COPY.confirm(review.count)}
            hint={IMPORT_COPY.confirmHint}
            onPress={props.onConfirm}
            busy={props.sending}
            disabled={props.grantStatus !== 'granted'}
          />
        ) : null}
        <ImportActionButton label={IMPORT_COPY.startOver} onPress={props.onStartOver} disabled={props.sending} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { marginTop: Spacing.xl },
  summary: { marginTop: Spacing.sm, padding: Spacing.lg, borderRadius: Radius.lg },
  line: { marginTop: Spacing.xs },
  section: { marginTop: Spacing.sm },
  note: { marginTop: Spacing.xs },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  entryText: { flex: 1, gap: Spacing.xs },
  entryAction: { maxWidth: 96, textAlign: 'right' },
  toggle: { minHeight: HitTarget, minWidth: HitTarget, justifyContent: 'center', alignItems: 'flex-end' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.xl },
});
