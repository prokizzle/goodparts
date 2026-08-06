import { useState } from 'react';
import { Modal, Pressable, ScrollView, Share, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';

import * as Sentry from '@sentry/react-native';

import { useTheme } from '../theme/ThemeContext';
import { makeStyles } from './ContentMenu.styles';
import {
  composeShareText,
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

interface ContentMenuProps {
  /** Fields for this screen, from the matching `*Fields()` helper. */
  fields: readonly CopyableField[];
  /** Heading for shared text (a date, a part name). Not used for copy. */
  shareHeading?: string | null;
  /** Describes the screen for assistive tech: "entry", "part", "person". */
  contentLabel: string;
}

export function ContentMenu({ fields, shareHeading = null, contentLabel }: ContentMenuProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  // Nothing to offer: a menu whose only outcome is an empty sheet is worse than no menu.
  // Happens on an entry that is still transcribing.
  if (fields.length === 0) return null;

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
      <TouchableOpacity
        onPress={() => setOpen(true)}
        style={styles.trigger}
        accessibilityRole="button"
        accessibilityLabel={`Copy or share this ${contentLabel}`}
        // Three dots read as "dot dot dot" without this.
        accessibilityHint="Opens a menu of things you can copy or share"
      >
        <Text style={styles.triggerGlyph}>•••</Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        {/* Tapping outside closes, which is what every sheet on both platforms does. */}
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close menu">
          {/* Swallow taps inside the sheet so they do not close it. */}
          {/* Bottom inset added at render: the sheet sits on the screen edge, and on a
              device with a home indicator the last row would otherwise land inside it. */}
          <Pressable style={[styles.sheet, { paddingBottom: styles.sheet.paddingVertical + insets.bottom }]} onPress={() => {}}>
            <ScrollView bounces={false}>
              {fields.map((field) => (
                <TouchableOpacity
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

              <TouchableOpacity
                style={[styles.row, styles.shareRow]}
                onPress={() => void share()}
                accessibilityRole="button"
                accessibilityLabel={`Share this ${contentLabel}`}
              >
                <Text style={styles.shareLabel}>Share…</Text>
              </TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
