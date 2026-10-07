import type { ReactNode } from 'react';
import { Pressable, Text, TouchableOpacity, View } from 'react-native';
import { ActiveOpacity } from '../../../design-tokens/interaction';
import { useTheme } from '../../../theme/ThemeContext';
import { ContentMenu } from '../../ContentMenu';
import { GoodPartsIcon } from '../../GoodPartsIcon';
import { PressableSurface, confirmDestructive } from '../../primitives';
import { promptOptionKey } from '../homePromptOptions';
import { QUOTE_SOURCE_LINK, QUOTE_SOURCE_LINK_LABEL, promptCardBodyLabel } from '../promptCardModel';
import type { PromptOption } from '../promptGenerator';
import { RECORD_HIT_SLOP, makeStyles } from './PromptCard.styles';

export interface PromptCardProps {
  option: PromptOption;
  /** Where the prompt comes from (promptProvenanceLabel). */
  provenance: string;
  /** No mic access, or a take already owns the mic. */
  recordDisabled: boolean;
  /** A take owns the mic. The menu is held back then, so the prompt a live take is answering
   *  cannot be retired out from under it. */
  takeInFlight: boolean;
  onRecord: (option: PromptOption) => void;
  /** Opens the prompt detail screen (`/prompt/[key]`) for this card's key. Absent: the
   *  headline and provenance are plain text. */
  onOpen?: (key: string) => void;
  /** Opens the earlier entry grounding a quote-back prompt (GOO-757). */
  onOpenSource?: (entryId: string) => void;
  /** Retire a server prompt (GOO-392). Offered only for a prompt with a server row. */
  onDismiss: (promptId: string) => void;
  /** The recording flow's error or hint, when this card's Record raised it. Shown under
   *  Record, because a blocked start opens no sheet and this is its only feedback. */
  recordStatus?: ReactNode;
  /** Arrived since Home was last seen (GOO-911): a small "New" chip marks it. Never reorders. */
  isNew?: boolean;
}

/** One prompt on the home tab: the question, where it comes from, and a Record action. */
export function PromptCard({
  option,
  provenance,
  recordDisabled,
  takeInFlight,
  onRecord,
  onOpen,
  onOpenSource,
  onDismiss,
  recordStatus,
  isNew = false,
}: PromptCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  // A local prompt (the daily one, a first-session lead) has no server row to retire, so it
  // gets no menu at all: an absent control reads as nothing, one that no-ops reads as broken.
  const serverId = option.id;
  const quoteSourceEntryId = option.quoteBack?.sourceEntryId;

  // The question leads and the provenance line sits under it (spec, "Prompt card").
  const bodyText = (
    <>
      {isNew && (
        <View style={styles.newChip}>
          <Text style={styles.newChipLabel}>New</Text>
        </View>
      )}
      <Text style={styles.headline}>{option.text}</Text>
      {option.quoteBack && <Text style={styles.quoteBack}>“{option.quoteBack.quotedSnippet}”</Text>}
      <Text style={styles.provenance} numberOfLines={2}>
        {provenance}
      </Text>
    </>
  );

  return (
    // No onPress: the surface renders as a plain View, so the body, the menu and Record are the
    // card's controls, each one a screen reader reaches on its own. A pressable card would
    // group Record and the menu into its own label.
    <PressableSurface style={styles.card}>
      {/* The menu shares the body's row at the headline's first line, so no empty row sits
          above the question, and it takes no height there (PromptCard.styles). */}
      <View style={styles.bodyRow}>
        {onOpen ? (
          <Pressable
            onPress={() => onOpen(promptOptionKey(option))}
            accessibilityRole="button"
            accessibilityLabel={promptCardBodyLabel(option.text, provenance, isNew, option.quoteBack?.quotedSnippet)}
            accessibilityHint="Opens where this question comes from"
            style={({ pressed }) => [styles.body, pressed && styles.bodyPressed]}
          >
            {bodyText}
          </Pressable>
        ) : (
          <View style={styles.body}>{bodyText}</View>
        )}
        {serverId !== null && (
          <View style={styles.menu}>
            <ContentMenu
              fields={[]}
              contentLabel="prompt"
              // Named after its prompt, as Record is: a list of cards would otherwise read as
              // a run of identical "Options for this prompt" buttons.
              triggerLabel={`Options: ${option.text}`}
              disabled={takeInFlight}
              actions={[
                {
                  id: 'dismiss',
                  // Named for the intent: the open prompt set is regenerated after every
                  // entry, so what this buys is the generator not asking it again.
                  label: 'Stop asking this',
                  // Retiring a prompt cannot be undone from the app, so it confirms first.
                  onPress: () =>
                    confirmDestructive({
                      title: 'Stop asking this?',
                      message: "This question won't be suggested again.",
                      confirmLabel: 'Stop asking',
                      onConfirm: () => onDismiss(serverId),
                    }),
                },
              ]}
            />
          </View>
        )}
      </View>
      {/* The provenance line already says where the quote came from (GOO-988); this is the
          one action on it, and only when there is somewhere to go. */}
      {quoteSourceEntryId && onOpenSource && (
        <TouchableOpacity
          onPress={() => onOpenSource(quoteSourceEntryId)}
          accessibilityRole="link"
          accessibilityLabel={QUOTE_SOURCE_LINK_LABEL}
          style={styles.quoteSource}
          activeOpacity={ActiveOpacity}
        >
          <Text style={styles.quoteSourceLabel}>{QUOTE_SOURCE_LINK}</Text>
        </TouchableOpacity>
      )}
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={() => onRecord(option)}
          disabled={recordDisabled}
          accessibilityState={{ disabled: recordDisabled }}
          accessibilityRole="button"
          accessibilityLabel={`Record: ${option.text}`}
          activeOpacity={ActiveOpacity}
          hitSlop={RECORD_HIT_SLOP}
          style={[styles.recordButton, recordDisabled && styles.recordButtonDisabled]}
        >
          <GoodPartsIcon name="micFill" size={15} color={recordDisabled ? colors.textMuted : colors.accentText} />
          <Text style={[styles.recordLabel, recordDisabled && styles.recordLabelDisabled]}>Record</Text>
        </TouchableOpacity>
      </View>
      {recordStatus}
    </PressableSurface>
  );
}
