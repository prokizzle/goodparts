import type { ReactNode } from 'react';
import { Pressable, Text, TouchableOpacity, View } from 'react-native';
import { ActiveOpacity } from '../../../design-tokens/interaction';
import { useTheme } from '../../../theme/ThemeContext';
import { ContentMenu } from '../../ContentMenu';
import { GoodPartsIcon } from '../../GoodPartsIcon';
import { PressableSurface, confirmDestructive } from '../../primitives';
import { promptOptionKey } from '../homePromptOptions';
import type { PromptOption } from '../promptGenerator';
import { RECORD_HIT_SLOP, makeStyles } from './PromptCard.styles';

export interface PromptCardProps {
  option: PromptOption;
  /** Where the prompt comes from (promptProvenanceLabel). */
  provenance: string;
  /** No mic access, or a take already owns the mic. */
  recordDisabled: boolean;
  onRecord: (option: PromptOption) => void;
  /** Absent until the prompt detail screen exists: the headline is then plain text, so
   *  nothing on the card points at a screen that is not there. */
  onOpen?: (key: string) => void;
  /** Retire a server prompt (GOO-392). Offered only for a prompt with a server row. */
  onDismiss: (promptId: string) => void;
  /** The recording flow's error or hint, when this card's Record raised it. Shown under
   *  Record, because a blocked start opens no sheet and this is its only feedback. */
  recordStatus?: ReactNode;
}

/** One prompt on the home tab: the question, where it comes from, and a Record action. */
export function PromptCard({
  option,
  provenance,
  recordDisabled,
  onRecord,
  onOpen,
  onDismiss,
  recordStatus,
}: PromptCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  // A local prompt (the daily one, a first-session lead) has no server row to retire, so it
  // gets no menu at all: an absent control reads as nothing, one that no-ops reads as broken.
  const serverId = option.id;

  return (
    // No onPress: the surface renders as a plain View, so the headline, the menu and Record
    // are the card's only controls.
    <PressableSurface style={styles.card}>
      {/* The question leads and the provenance line sits under it (spec, "Prompt card"). The
          menu shares the headline's first line, so no empty row sits above the question. */}
      <View style={styles.headlineRow}>
        {onOpen ? (
          <Pressable
            onPress={() => onOpen(promptOptionKey(option))}
            accessibilityRole="button"
            accessibilityHint="Opens where this question comes from"
            style={({ pressed }) => [styles.headlineSlot, pressed && styles.headlinePressed]}
          >
            <Text style={styles.headline}>{option.text}</Text>
          </Pressable>
        ) : (
          <Text style={[styles.headline, styles.headlineSlot]}>{option.text}</Text>
        )}
        {serverId !== null && (
          <View style={styles.menu}>
            <ContentMenu
              fields={[]}
              contentLabel="prompt"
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
      <Text style={styles.provenance} numberOfLines={2}>
        {provenance}
      </Text>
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
