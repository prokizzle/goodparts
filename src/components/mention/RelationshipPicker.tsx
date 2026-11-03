import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { RELATIONSHIP_OPTIONS, relationshipLabel } from './relationshipOptions';

interface RelationshipPickerProps {
  visible: boolean;
  personName: string;
  /** The current value, for the checked state; undefined when unset. */
  current?: string;
  onSelect: (relationship: string | null) => void;
  onClose: () => void;
  /**
   * Holds every choice while true (GOO-918: no collection grant). Typed words stay in the field, so
   * they can be saved once the hold lifts.
   */
  blocked?: boolean;
  /** Shown at the top of the sheet: the inline collection note while the choices are held. */
  notice?: ReactNode;
}

/** GOO-457: correct a detected relationship. Sheet chrome mirrors ContentMenu
 *  (scrim + overlay tokens, tap-outside closes, inner press-swallower); the
 *  options are radios; "something else" is free text because the DB column is.
 *  Selecting hands the field to the user; Clear returns it to the model. */
export function RelationshipPicker({ visible, personName, current, onSelect, onClose, blocked = false, notice }: RelationshipPickerProps) {
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const [custom, setCustom] = useState('');

  const commit = (value: string | null) => {
    if (blocked) return;
    setCustom('');
    onSelect(value);
  };

  // Dismissing without choosing also drops the draft — stale text reappearing
  // on the next open reads as a bug (review catch on #298).
  const close = () => {
    setCustom('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      {/* The "Something else…" row is a TextInput at the bottom of the sheet, and under
          edge-to-edge Android adjustResize no longer resizes modal content (RN forces
          modals edge-to-edge at the host level) — without this the keyboard covers the
          field while typing (GOO-493). `padding` behaves on both platforms. */}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        {/* goodparts-rmr (A11Y-02): the backdrop is a sibling of the sheet, a tap target for
            sighted users only. VoiceOver stays inside the modal sheet and closes it with the
            escape gesture; the Modal holds TalkBack, where the back action closes it. */}
        <Pressable
          testID="relationship-picker-backdrop"
          style={styles.backdrop}
          onPress={close}
          accessible={false}
          importantForAccessibility="no"
        />
          {/* Bottom inset added at render, mirroring ContentMenu: the sheet sits on the
              screen edge, and under edge-to-edge the last row otherwise lands under the
              home indicator / 3-button nav scrim. */}
          <View
            testID="relationship-picker-sheet"
            accessibilityViewIsModal
            onAccessibilityEscape={close}
            style={[styles.sheet, { paddingBottom: styles.sheet.paddingVertical + insets.bottom }]}
          >
          <Text style={[type.sectionEyebrow, styles.heading, { color: colors.textSecondary }]} numberOfLines={2}>
            {`How do you know ${personName}?`}
          </Text>
          {notice}
          <ScrollView bounces={false}>
            {RELATIONSHIP_OPTIONS.map((option) => {
              const selected = current?.toLowerCase() === option;
              return (
                <TouchableOpacity
                  key={option}
                  activeOpacity={ActiveOpacity}
                  style={[styles.row, blocked && styles.held]}
                  onPress={() => commit(option)}
                  disabled={blocked}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled: blocked }}
                >
                  <Text style={[type.body, { color: colors.textPrimary }]}>{relationshipLabel(option)}</Text>
                  {selected ? <GoodPartsIcon name="check" size={16} color={colors.accentText} /> : null}
                </TouchableOpacity>
              );
            })}
            <View style={styles.customRow}>
              <TextInput
                value={custom}
                onChangeText={setCustom}
                placeholder="Something else…"
                placeholderTextColor={colors.textMuted}
                style={[type.body, styles.customInput, { color: colors.textPrimary, borderColor: colors.hairline }]}
                accessibilityLabel="Custom relationship"
                onSubmitEditing={() => custom.trim() && commit(custom.trim().toLowerCase())}
                returnKeyType="done"
              />
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                style={styles.saveCustom}
                onPress={() => custom.trim() && commit(custom.trim().toLowerCase())}
                disabled={blocked || !custom.trim()}
                accessibilityRole="button"
                accessibilityState={{ disabled: blocked || !custom.trim() }}
              >
                <Text style={[type.captionBoldLabel, { color: custom.trim() ? colors.accentText : colors.textMuted }]}>
                  Save
                </Text>
              </TouchableOpacity>
            </View>
            {current ? (
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                style={[styles.row, blocked && styles.held]}
                onPress={() => commit(null)}
                disabled={blocked}
                accessibilityRole="button"
                accessibilityHint="Removes your correction so the app can suggest again"
              >
                <Text style={[type.body, { color: colors.textSecondary }]}>Clear. Let the app suggest</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
          </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // Anchors the sheet to the bottom; the backdrop fills the screen behind it.
    flex: { flex: 1, justifyContent: 'flex-end' },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.scrim,
    },
    sheet: {
      backgroundColor: colors.surfaceOverlay,
      borderTopLeftRadius: Radius.xl,
      borderTopRightRadius: Radius.xl,
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.xl,
      maxHeight: '60%',
    },
    heading: { paddingVertical: Spacing.sm },
    held: { opacity: 0.4 },
    row: {
      minHeight: HitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    customRow: {
      minHeight: HitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
    },
    customInput: {
      flex: 1,
      borderBottomWidth: StyleSheet.hairlineWidth,
      paddingVertical: Spacing.sm,
    },
    saveCustom: {
      minHeight: HitTarget,
      minWidth: HitTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
