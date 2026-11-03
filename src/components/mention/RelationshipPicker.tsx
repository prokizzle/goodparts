import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { useSheetRoute } from '../sheets/sheetBridge';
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

/** What the relationship-picker route renders from: the picker's props without `visible`. */
export type RelationshipPickerEntry = Omit<RelationshipPickerProps, 'visible' | 'onClose'> & {
  onDismiss: () => void;
};

/** The relationship-picker route (app/relationship-picker.tsx), a formSheet in the root Stack. */
export const RELATIONSHIP_PICKER_HREF = '/relationship-picker';

/** GOO-457: correct a detected relationship. A native formSheet route since goodparts-i4h: it
 *  rises, opens at 60% and drags to full height, and a swipe down closes it. Mention detail keeps
 *  this `visible` API; the sheet bridge carries the props, including the live hold and its note.
 *  `onSelect` runs once the sheet has gone. */
export function RelationshipPicker({ visible, onClose, ...rest }: RelationshipPickerProps) {
  const router = useRouter();
  useSheetRoute<RelationshipPickerEntry>(
    'relationship-picker',
    RELATIONSHIP_PICKER_HREF,
    visible,
    { ...rest, onDismiss: onClose },
    router.push,
  );
  return null;
}

type RelationshipPickerContentProps = Omit<RelationshipPickerEntry, 'onDismiss'> & {
  onClose: () => void;
};

/** The picker itself, rendered by the route inside the native sheet. The options are radios;
 *  "something else" is free text because the DB column is. Selecting hands the field to the
 *  user; Clear returns it to the model. A draft lives only as long as the sheet: a dismissal drops
 *  it, since stale text reappearing on the next open reads as a bug (review catch on #298). */
export function RelationshipPickerContent({
  personName,
  current,
  onSelect,
  onClose,
  blocked = false,
  notice,
}: RelationshipPickerContentProps) {
  const { colors, type } = useTheme();
  const [custom, setCustom] = useState('');

  const commit = (value: string | null) => {
    if (blocked) return;
    onSelect(value);
  };

  return (
    // The "Something else…" row is a TextInput at the bottom of the sheet; this keeps it above
    // the keyboard (GOO-493). `padding` behaves on both platforms.
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      {/* goodparts-rmr (A11Y-02): the sheet is modal to VoiceOver and closes on the escape
          gesture. The native sheet replaced the scrim backdrop: a swipe down closes it. The
          bottom inset is measured: none while the sheet floats clear of the home indicator. */}
      <SafeAreaView
        edges={['bottom']}
        testID="relationship-picker-sheet"
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={styles.sheet}
      >
          <Text style={[type.sectionEyebrow, styles.heading, { color: colors.textSecondary }]} numberOfLines={2}>
            {`How do you know ${personName}?`}
          </Text>
          {notice}
          {/* Bounces only when it overflows (MOT-13). */}
          <ScrollView alwaysBounceVertical={false}>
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
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The native sheet draws the surface, corners and grabber (goodparts-i4h); GOO-442's
  // modal-panel fill is set on the route's content style.
  sheet: {
    flex: 1,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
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
