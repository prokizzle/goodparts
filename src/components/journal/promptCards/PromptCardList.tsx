import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { FSMention, FSPart } from '../../../store/journalStore';
import { useTheme } from '../../../theme/ThemeContext';
import { CardEntrance } from '../CardEntrance';
import { CardExit } from '../CardExit';
import { promptOptionKey } from '../homePromptOptions';
import { promptProvenanceLabel, resolveSubjectInfo } from '../promptCardModel';
import type { PromptOption } from '../promptGenerator';
import { PromptCard } from './PromptCard';
import { makeStyles } from './PromptCard.styles';

/** The recording flow's status and the key of the card whose Record raised it. */
export interface PromptCardRecordStatus {
  key: string;
  node: ReactNode;
}

export interface PromptCardListProps {
  options: readonly PromptOption[];
  // The store's rows, exactly as journal.tsx reads them (not model Part/Mention: TS2322).
  parts: readonly FSPart[];
  mentions: readonly FSMention[];
  /** No mic access: every Record button is disabled. */
  recordDisabled: boolean;
  /** A take owns the mic. Record would be a stop toggle then, and home never stops a take; the
   *  menu is held back too, so the prompt the take answers cannot be retired under it. */
  takeInFlight: boolean;
  onRecord: (option: PromptOption) => void;
  /** Opens the prompt detail screen for a card's key. Absent: each card's body is plain text. */
  onOpen?: (key: string) => void;
  /** Opens the owner-scoped entry quoted by a follow-up prompt. */
  onOpenSource?: (entryId: string) => void;
  onDismiss: (promptId: string) => void;
  /** Rendered under the Record of the card with this key, and in no other card. */
  recordStatus?: PromptCardRecordStatus;
  /** Server ids of the prompts to mark "New" (usePromptNewChips). Marks only; the order stands. */
  newIds?: ReadonlySet<string>;
  /** Home's card entrance (goodparts-5gj): the first card's slot, counted down the screen. */
  entrance?: { firstSlot: number; reduceMotion: boolean; ready: boolean };
}

/**
 * Every record-answerable prompt as its own card, in the order selectHomePromptOptions
 * gives them (first-session lead, server prompts by priority, then the daily prompt).
 */
export function PromptCardList({
  options,
  parts,
  mentions,
  recordDisabled,
  takeInFlight,
  onRecord,
  onOpen,
  onOpenSource,
  onDismiss,
  recordStatus,
  newIds,
  entrance,
}: PromptCardListProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  return (
    <View style={styles.list}>
      {options.map((option, index) => {
        const key = promptOptionKey(option);
        // goodparts-jss (MOT-07): "Stop asking this" folds the card away before it retires.
        const card = (
          <CardExit
            // Keyed by the option's stable key, not its index, so a prompt retiring does not
            // hand one card's mounted state to the card after it.
            key={key}
            onDismiss={onDismiss}
          >
            {(leave) => (
              <PromptCard
                option={option}
                provenance={promptProvenanceLabel(option, resolveSubjectInfo(option, parts, mentions))}
                recordDisabled={recordDisabled || takeInFlight}
                takeInFlight={takeInFlight}
                onRecord={onRecord}
                onOpen={onOpen}
                onOpenSource={onOpenSource}
                onDismiss={leave}
                recordStatus={recordStatus?.key === key ? recordStatus.node : undefined}
                isNew={option.id !== null && newIds?.has(option.id) === true}
              />
            )}
          </CardExit>
        );
        if (!entrance) return card;
        // The wrapper takes the same key, so only a prompt new to the list plays its entrance.
        return (
          <CardEntrance
            key={key}
            slot={entrance.firstSlot + index}
            reduceMotion={entrance.reduceMotion}
            ready={entrance.ready}
          >
            {card}
          </CardEntrance>
        );
      })}
    </View>
  );
}
