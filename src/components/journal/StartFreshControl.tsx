import { Pressable, StyleSheet, Text } from 'react-native';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { useJournalStore } from '../../store/journalStore';
import { confirmDestructive } from '../primitives';
import {
  FRESH_START_ACTION_LABEL,
  FRESH_START_CONFIRM_BODY,
  FRESH_START_CONFIRM_BUTTON,
  FRESH_START_CONFIRM_TITLE,
} from '../../services/sessionUnreadableEscape';

/**
 * "Start fresh on this device", under the journal's empty prompt when the session this device
 * holds cannot be decrypted (GOO-535). Home and History both show it, so it lives here once.
 *
 * Confirmed through the shared destructive primitive: it discards that session, and the copy
 * says plainly what that costs.
 */
export function StartFreshControl() {
  const { colors } = useTheme();
  const onPress = () =>
    confirmDestructive({
      title: FRESH_START_CONFIRM_TITLE,
      message: FRESH_START_CONFIRM_BODY,
      confirmLabel: FRESH_START_CONFIRM_BUTTON,
      onConfirm: () => void useJournalStore.getState().startFresh(),
    });
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={FRESH_START_ACTION_LABEL}
      style={({ pressed }) => [styles.control, pressed && { opacity: 0.6 }]}
    >
      <Text style={[styles.text, { color: colors.textSecondary }]}>{FRESH_START_ACTION_LABEL}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // A quiet text control under the empty prompt: the destructive weight lives in the
  // confirmation it opens, not in the resting state.
  control: {
    minHeight: HitTarget,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
  },
  text: { fontSize: 13.5, lineHeight: 19, textDecorationLine: 'underline' },
});
