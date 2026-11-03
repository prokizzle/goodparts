import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme/ThemeContext';
import { makeStyles } from './ContentMenu.styles';
import { GoodPartsIcon } from './GoodPartsIcon';
import { ActiveOpacity } from '../design-tokens/interaction';
import { contentMenuTriggerHint, contentMenuTriggerLabel } from '../services/contentActions';
import { contentMenuItems, runContentMenuItem, type ContentMenuProps } from './contentMenuModel';

/**
 * The top-right overflow menu on a content screen: copy any field, or share (GOO-366). This is
 * its bottom-panel presentation, used on Android; iOS shows a native pull-down from the trigger
 * instead (ContentMenu.ios.tsx, goodparts-i4h). What the menu offers is decided in
 * contentMenuModel.ts for both.
 *
 * Every label names the CONTENT and never a use, a recipient or a purpose. That is the
 * whole reason this exists in the shape it does: GOO-132 proposed "Share this week with
 * your therapist" and was closed partly on App Store Guideline 1.4.1, which treats an app
 * positioning its output as clinical material as a medical app. Handing someone their own
 * writing carries none of that.
 */
export function ContentMenuPanel({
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

  const items = contentMenuItems({ fields, shareable, actions, contentLabel });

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
            {/* Bounces only when it overflows (MOT-13). */}
            <ScrollView alwaysBounceVertical={false} style={styles.scroll}>
              {items.map((item) => (
                <TouchableOpacity activeOpacity={ActiveOpacity}
                  key={item.key}
                  style={[styles.row, item.startsGroup && styles.shareRow]}
                  onPress={() => {
                    setOpen(false);
                    runContentMenuItem(item, shareHeading, fields);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={item.accessibilityLabel}
                >
                  <Text
                    style={
                      item.kind === 'share'
                        ? styles.shareLabel
                        : [styles.rowLabel, item.destructive && styles.rowLabelDestructive]
                    }
                  >
                    {item.title}
                  </Text>
                  {item.subtitle ? <Text style={styles.rowBadge}>{item.subtitle}</Text> : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
