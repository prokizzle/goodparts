import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { Tracking } from '../../design-tokens/typography';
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
}

/** GOO-457: correct a detected relationship. Sheet chrome mirrors ContentMenu
 *  (scrim + overlay tokens, tap-outside closes, inner press-swallower); the
 *  options are radios; "something else" is free text because the DB column is.
 *  Selecting hands the field to the user; Clear returns it to the model. */
export function RelationshipPicker({ visible, personName, current, onSelect, onClose }: RelationshipPickerProps) {
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const [custom, setCustom] = useState('');

  const commit = (value: string | null) => {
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
        <Pressable style={styles.backdrop} onPress={close} accessibilityRole="button" accessibilityLabel="Close relationship picker">
          {/* Bottom inset added at render, mirroring ContentMenu: the sheet sits on the
              screen edge, and under edge-to-edge the last row otherwise lands under the
              home indicator / 3-button nav scrim. */}
          <Pressable
            style={[styles.sheet, { paddingBottom: styles.sheet.paddingVertical + insets.bottom }]}
            onPress={() => {}}
            accessible={false}
          >
          <Text style={[type.sectionEyebrow, styles.heading, { color: colors.textSecondary }]}>
            {`How do you know ${personName}?`}
          </Text>
          <ScrollView bounces={false}>
            {RELATIONSHIP_OPTIONS.map((option) => {
              const selected = current?.toLowerCase() === option;
              return (
                <TouchableOpacity
                  key={option}
                  activeOpacity={ActiveOpacity}
                  style={styles.row}
                  onPress={() => commit(option)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                >
                  <Text style={[type.body, { color: colors.textPrimary }]}>{relationshipLabel(option)}</Text>
                  {selected ? <GoodPartsIcon name="check" size={16} color={colors.primary} /> : null}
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
                disabled={!custom.trim()}
                accessibilityRole="button"
                accessibilityState={{ disabled: !custom.trim() }}
              >
                <Text style={[type.captionBold, { color: custom.trim() ? colors.accentText : colors.textMuted, letterSpacing: Tracking.label }]}>
                  Save
                </Text>
              </TouchableOpacity>
            </View>
            {current ? (
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                style={styles.row}
                onPress={() => commit(null)}
                accessibilityRole="button"
                accessibilityHint="Removes your correction so the app can suggest again"
              >
                <Text style={[type.body, { color: colors.textSecondary }]}>Clear. Let the app suggest</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    flex: { flex: 1 },
    backdrop: {
      flex: 1,
      backgroundColor: colors.scrim,
      justifyContent: 'flex-end',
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
