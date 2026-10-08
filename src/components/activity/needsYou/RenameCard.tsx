import type { FSPart } from '../../../store/journalStoreTypes';
import type { RenameSuggestion } from '../../settings/renamePrompts';
import { useRenameSuggestionActions } from '../../settings/useRenameSuggestionActions';
import { DecisionCard } from './DecisionCard';
import { CollectionConsentNoteAuto } from '../../consent/CollectionConsentNote';
import { ProvenanceLine } from './ProvenanceLine';
import { KEEP_THIS_NAME, keepNameLabel, promptReason, RENAME_NOTE, renameTitleLabel } from './needsYouCopy';
import { RenameTitle } from './RenameTitle';
import type { Provenance } from './provenance';

/** A rename suggestion: the same flow, collision→merge included, as Settings > Parts. The
 *  proposal is the headline ("Fixer to The Fixer"), as the names are on a merge card. */
export function RenameCard({
  suggestion,
  provenance,
  online,
}: {
  suggestion: RenameSuggestion<FSPart>;
  provenance: Provenance | null;
  online: boolean;
}) {
  const { busy, error, grantRefused, onRename, onDismiss } = useRenameSuggestionActions(suggestion);
  const { part, suggestedName } = suggestion;
  return (
    <DecisionCard
      title={<RenameTitle from={part.name} to={suggestedName} />}
      titleLabel={renameTitleLabel(part.name, suggestedName)}
      reason={promptReason(suggestion.prompt)}
      note={RENAME_NOTE}
      provenance={<ProvenanceLine provenance={provenance} />}
      error={error}
      errorAside={grantRefused ? <CollectionConsentNoteAuto /> : null}
      online={online}
      busy={busy === 'rename' ? 'primary' : busy}
      primary={{
        label: 'Rename',
        accessibilityLabel: `Rename ${part.name} to ${suggestedName}`,
        onPress: () => void onRename(),
      }}
      dismiss={{ label: KEEP_THIS_NAME, accessibilityLabel: keepNameLabel(part.name), onPress: () => void onDismiss() }}
    />
  );
}
