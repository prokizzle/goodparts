import { useState } from 'react';
import { Modal, Pressable, ScrollView, Share, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';

import * as Sentry from '@sentry/react-native';

import { useTheme } from '../theme/ThemeContext';
import { makeStyles } from './ContentMenu.styles';
import { GoodPartsIcon } from './GoodPartsIcon';
import { ActiveOpacity } from '../design-tokens/interaction';
import {
  composeShareText,
  contentMenuTriggerHint,
  contentMenuTriggerLabel,
  defaultShareFields,
  type CopyableField,
} from '../services/contentActions';

/**
 * The top-right overflow menu on a content screen: copy any field, or share (GOO-366).
 *
 * Deliberately dumb. Which fields exist, what they are called and who wrote them is
 * decided by `services/contentActions.ts`, which is pure and fully covered — this only
 * renders the list and calls the platform.
 *
 * Every label names the CONTENT and never a use, a recipient or a purpose. That is the
 * whole reason this exists in the shape it does: GOO-132 proposed "Share this week with
 * your therapist" and was closed partly on App Store Guideline 1.4.1, which treats an app
 * positioning its output as clinical material as a medical app. Handing someone their own
 * writing carries none of that.
 */

/**
 * A non-copy action offered at the bottom of the sheet (GOO-392).
 *
 * Exists so a rare per-item action can reuse this sheet — its trigger, backdrop, hit
 * targets and screen-reader handling — instead of a second near-identical component. The
 * app has no long-press or swipe-action vocabulary anywhere, so the ellipsis trigger is
 * the only affordance for this kind of thing that a user has already been taught here.
 */
export interface ContentMenuAction {
  id: string;
  label: string;
  onPress: () => void;
  /** Irreversible (deleting an entry, GOO-1040): the label takes the error ink, as part delete does. */
  destructive?: boolean;
}

interface ContentMenuProps {
  /** Fields for this screen, from the matching `*Fields()` helper. */
  fields: readonly CopyableField[];
  /** Heading for shared text (a date, a part name). Not used for copy. */
  shareHeading?: string | null;
  /** Describes the screen for assistive tech: "entry", "part", "person". */
  contentLabel: string;
  /** Extra actions below the share row. Home's server prompt cards pass "Stop asking this" here,
   *  with no fields; every other caller passes none. */
  actions?: readonly ContentMenuAction[];
  /**
   * How the trigger's hint names `actions` after copy and share ("and other actions"), in the
   * caller's reviewed copy. Used only while there are actions.
   */
  actionsHint?: string;
  /**
   * The trigger's accessible name, in place of "Options for this <contentLabel>". For a menu
   * repeated down a list, where every trigger would otherwise share one name and none would
   * say which item it belongs to (GOO-726).
   */
  triggerLabel?: string;
  /** Dims the trigger and ignores taps, for a moment when the menu's actions must not run. */
  disabled?: boolean;
  /**
   * Says the trigger is busy to assistive tech, for work one of its actions started that is still
   * running (an entry delete, GOO-1040). Retry buttons say the same while they run.
   */
  busy?: boolean;
  /**
   * False for content that must never leave the app through the share sheet: an unsent letter
   * (GOO-787, backend decision 019). The menu then offers copy only, and says so.
   */
  shareable?: boolean;
}

export function ContentMenu({
  fields,
  shareHeading = null,
  contentLabel,
  actions = [],
  actionsHint,
  triggerLabel,
  disabled = false,
  busy = false,
  shareable = true,
}: ContentMenuProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  // Nothing to offer: a menu whose only outcome is an empty sheet is worse than no menu.
  // Happens on an entry that is still transcribing, which has no fields yet (GOO-366). A
  // trigger that opens nothing reads as broken; an absent one reads as nothing at all. (A
  // local prompt card, with no server row to act on, renders no menu in the first place.)
  if (fields.length === 0 && actions.length === 0) return null;

  // Both handlers swallow their own failures. These call native modules — a clipboard
  // that refuses, a share sheet that will not present — and an unhandled rejection from a
  // tap is a redbox in dev and a silent crash risk in release. Copy and share are
  // conveniences; neither is worth taking the screen down for.
  async function copy(field: CopyableField) {
    setOpen(false);
    try {
      // Verbatim, with no heading and no provenance note. The user picked this one field
      // and is pasting it somewhere they are already typing — they know what they tapped.
      // Sharing is the case that needs labelling, because the reader chose none of it.
      await Clipboard.setStringAsync(field.value);
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'contentMenu.copy', field: field.id } });
    }
  }

  async function share() {
    setOpen(false);
    const message = composeShareText(shareHeading, defaultShareFields(fields));
    if (!message) return;
    try {
      await Share.share({ message });
    } catch (e) {
      // Includes the user dismissing the sheet on some platforms, so this is reported
      // rather than surfaced — nothing here is worth interrupting them over.
      Sentry.captureException(e, { tags: { flow: 'contentMenu.share' } });
    }
  }

  return (
    <>
      <TouchableOpacity activeOpacity={ActiveOpacity}
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityState={{ disabled, busy }}
        style={styles.trigger}
        accessibilityRole="button"
        accessibilityLabel={triggerLabel ?? contentMenuTriggerLabel(fields.length > 0, shareable, contentLabel)}
        // Three dots read as "dot dot dot" without this. The hint has to match what the
        // sheet actually contains — promising copy and share to someone whose only option
        // is an action is worse than saying nothing.
        accessibilityHint={contentMenuTriggerHint(fields.length > 0, shareable, actions.length > 0 ? actionsHint : undefined)}
      >
        <GoodPartsIcon name="more" size={18} color={disabled ? colors.textMuted : colors.textSecondary} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        {/* goodparts-rmr (A11Y-01): the backdrop is a sibling of the sheet, not its wrapper.
            Tapping outside closes, which is what every sheet on both platforms does, but the
            backdrop is a target for sighted users only: VoiceOver stays inside the modal sheet
            and closes it with the escape gesture, and the Modal holds TalkBack in its own
            window, where the platform back action closes it. */}
        <View style={styles.container}>
          <Pressable
            testID="content-menu-backdrop"
            style={styles.backdrop}
            onPress={() => setOpen(false)}
            accessible={false}
            importantForAccessibility="no"
          />
          {/* Bottom inset added at render: the sheet sits on the screen edge, and on a
              device with a home indicator the last row would otherwise land inside it. */}
          <View
            testID="content-menu-sheet"
            accessibilityViewIsModal
            onAccessibilityEscape={() => setOpen(false)}
            style={[styles.sheet, { paddingBottom: styles.sheet.paddingVertical + insets.bottom }]}
          >
            <ScrollView bounces={false} style={styles.scroll}>
              {fields.map((field) => (
                <TouchableOpacity activeOpacity={ActiveOpacity}
                  key={field.id}
                  style={styles.row}
                  onPress={() => void copy(field)}
                  accessibilityRole="button"
                  // The rows are near-identical by label ("Summary", "Title"), so the
                  // accessible name has to carry both the action and whose words these
                  // are — otherwise VoiceOver reads a list of nouns.
                  accessibilityLabel={
                    field.source === 'you'
                      ? `Copy ${field.label.toLowerCase()}, your words`
                      : `Copy ${field.label.toLowerCase()}, written by GoodParts`
                  }
                >
                  <Text style={styles.rowLabel}>Copy {field.label.toLowerCase()}</Text>
                  {field.source === 'goodparts' && <Text style={styles.rowBadge}>GoodParts</Text>}
                </TouchableOpacity>
              ))}

              {fields.length > 0 && shareable && (
                <TouchableOpacity activeOpacity={ActiveOpacity}
                  style={[styles.row, styles.shareRow]}
                  onPress={() => void share()}
                  accessibilityRole="button"
                  accessibilityLabel={`Share this ${contentLabel}`}
                >
                  <Text style={styles.shareLabel}>Share…</Text>
                </TouchableOpacity>
              )}

              {actions.map((action, i) => (
                <TouchableOpacity activeOpacity={ActiveOpacity}
                  key={action.id}
                  // Divider only above the first action, so a run of them reads as one
                  // group rather than a stack of separated rows.
                  style={[styles.row, i === 0 && styles.shareRow]}
                  onPress={() => {
                    setOpen(false);
                    action.onPress();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                >
                  <Text style={[styles.rowLabel, action.destructive && styles.rowLabelDestructive]}>{action.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
