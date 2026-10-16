import { Text } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { useJournalStore } from '../../../store/journalStore';
import { useTheme } from '../../../theme/ThemeContext';
import type { FSMention, FSPart } from '../../../store/journalStoreTypes';
import { mergeCandidateName, type MergeCandidate } from '../../part/mergeCandidates';
import { partMergeActionOptions, personMergeActionOptions } from '../../part/mergeActionOptions';
import { useMergeCandidateActions } from '../../part/useMergeCandidateActions';
import { DecisionCard } from './DecisionCard';
import { CollectionConsentNoteAuto } from '../../consent/CollectionConsentNote';
import { ProvenanceLine } from './ProvenanceLine';
import {
  DIFFERENT_PEOPLE,
  differentPeopleLabel,
  KEEP_SEPARATE,
  keepSeparateLabel,
  MERGE,
  mergeLabel,
  pairLabel,
  PART_MERGE_FALLBACK,
  partMergeNote,
  PERSON_MERGE_FALLBACK,
  personMergeNote,
  promptReasonOr,
  SAME_PERSON,
  samePersonLabel,
} from './needsYouCopy';
import type { Provenance } from './provenance';

interface MergeCardProps<T> {
  candidate: MergeCandidate<T>;
  provenance: Provenance | null;
  online: boolean;
}

/** "Fixer · The Protector"; the card speaks it as "Fixer and The Protector" (pairLabel). */
function PairTitle({ a, b }: { a: string; b: string }) {
  const { colors } = useTheme();
  return (
    <>
      {a} <Text style={{ color: colors.textMuted }}>·</Text> {b}
    </>
  );
}

const cardBusy = (busy: 'merge' | 'dismiss' | null) => (busy === 'merge' ? 'primary' : busy);

/** A part pair: the same options, hook and prompt row as the Home banner and Settings > Parts. */
export function PartMergeCard({ candidate, provenance, online }: MergeCardProps<FSPart>) {
  const mergeParts = useJournalStore((s) => s.mergeParts);
  const getUndoableMerge = useJournalStore((s) => s.getUndoableMerge);
  const undoMerge = useJournalStore((s) => s.undoMerge);
  const { busy, error, grantRefused, onMerge, onDismiss } = useMergeCandidateActions(
    partMergeActionOptions(candidate, { mergeParts, getUndoableMerge, undoMerge, report: Sentry.captureException }),
  );
  const { primary, secondary } = candidate;
  return (
    <DecisionCard
      title={<PairTitle a={primary.name} b={secondary.name} />}
      titleLabel={pairLabel(primary.name, secondary.name)}
      reason={promptReasonOr(candidate.prompt, PART_MERGE_FALLBACK)}
      note={partMergeNote(mergeCandidateName(candidate))}
      provenance={<ProvenanceLine provenance={provenance} />}
      error={error}
      errorAside={grantRefused ? <CollectionConsentNoteAuto /> : null}
      online={online}
      busy={cardBusy(busy)}
      primary={{ label: MERGE, accessibilityLabel: mergeLabel(primary.name, secondary.name), onPress: onMerge }}
      dismiss={{
        label: KEEP_SEPARATE,
        accessibilityLabel: keepSeparateLabel(primary.name, secondary.name),
        onPress: () => void onDismiss(),
      }}
    />
  );
}

/** A person pair (the duplicate stage or reconcile_person's relationship guard). */
export function PersonMergeCard({ candidate, provenance, online }: MergeCardProps<FSMention>) {
  const mergePersons = useJournalStore((s) => s.mergePersons);
  const { busy, error, onMerge, onDismiss } = useMergeCandidateActions(
    personMergeActionOptions(candidate, { mergePersons, report: Sentry.captureException }),
  );
  const { primary, secondary } = candidate;
  return (
    <DecisionCard
      title={<PairTitle a={primary.name} b={secondary.name} />}
      titleLabel={pairLabel(primary.name, secondary.name)}
      reason={promptReasonOr(candidate.prompt, PERSON_MERGE_FALLBACK)}
      note={personMergeNote(primary.name, secondary.name)}
      provenance={<ProvenanceLine provenance={provenance} />}
      error={error}
      online={online}
      busy={cardBusy(busy)}
      primary={{ label: SAME_PERSON, accessibilityLabel: samePersonLabel(primary.name, secondary.name), onPress: onMerge }}
      dismiss={{
        label: DIFFERENT_PEOPLE,
        accessibilityLabel: differentPeopleLabel(primary.name, secondary.name),
        onPress: () => void onDismiss(),
      }}
    />
  );
}
