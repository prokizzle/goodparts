import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { HitTarget, Radius, Spacing } from '../design-tokens/spacing';
import { useTheme } from '../theme/ThemeContext';
import { GoodPartsIcon } from './GoodPartsIcon';
import { useRecording } from './recording/RecordingProvider';
import {
  reflectSubjectAccessibilityLabel,
  type ReflectSubject,
} from '../data/reflectSubject';
import { REFLECT_BUTTON_LABEL, reflectButtonSurface } from './reflectButtonState';

interface ReflectButtonProps {
  /** What tapping this will reflect on. */
  subject: ReflectSubject;
  /** Layout only — spacing from the surrounding screen. StyleProp, not `object`, so an
   *  array or a registered stylesheet id type-checks the way RN callers expect. */
  style?: StyleProp<ViewStyle>;
}

/**
 * The single reflect control, shared by part, mention and entry detail (GOO-388).
 *
 * One component rather than a row per screen so the affordance is learned once: the
 * insight card taught "mic glyph + Reflect on this", and a user who finds it on a part
 * should not have to recognise a second shape somewhere else. It also keeps the
 * accessibility label derived from the subject in one place, so its kinds cannot drift
 * into inconsistent phrasings.
 *
 * Not offered on the parts/mentions LIST screens, deliberately. Eight reflect buttons
 * down a list reads as a to-do list of parts to get through, which is the opposite of
 * how IFS treats them — the invitation belongs on the screen you opened on purpose.
 */
export function ReflectButton({ subject, style }: ReflectButtonProps) {
  const { colors, type } = useTheme();
  const { openReflectRecord, takeInFlight } = useRecording();
  const styles = makeStyles(colors);

  // `takeInFlight`, not `recording`: openReflectRecord refuses while a start is merely
  // DISPATCHED too, and keying this on `recording` alone left a window where the control
  // rendered enabled and swallowed the tap — the exact dead-control bug the disabled
  // state exists to prevent. The provider exposes the guard's own condition so the two
  // cannot drift apart again.
  const surface = reflectButtonSurface(takeInFlight);

  return (
    <Pressable
      onPress={() => openReflectRecord(subject)}
      disabled={surface.disabled}
      accessibilityRole="button"
      accessibilityLabel={reflectSubjectAccessibilityLabel(subject)}
      accessibilityHint={surface.hint ?? undefined}
      accessibilityState={{ disabled: surface.disabled }}
      style={({ pressed }) => [
        styles.root,
        {
          backgroundColor: pressed ? colors.accent + '1f' : colors.accent + '12',
          borderColor: colors.accent + (pressed ? '55' : '33'),
          opacity: surface.disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {/* GOO-438: the button's tint/border fills above stay accent (brand), but
          the label is informational text and the mic icon pairs with it — both
          take accentText (accent was 2.37:1 on the light background; accentText
          still clears 4.5:1 over the accent+'1f' pressed tint). */}
      <View style={styles.row}>
        <GoodPartsIcon name="micFill" size={15} color={colors.accentText} />
        <Text style={[type.subheadline, { color: colors.accentText }]}>
          {REFLECT_BUTTON_LABEL}
        </Text>
      </View>
    </Pressable>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    root: {
      minHeight: HitTarget,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: Radius.pill,
      borderWidth: 0.5,
      paddingHorizontal: Spacing.xl,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  });
