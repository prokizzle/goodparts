import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { makeAnalyticsConsentStyles } from './analyticsConsentStyles';

export const CONSENT_ALLOW_LABEL = 'Allow';
export const CONSENT_NOT_NOW_LABEL = 'Not now';
/** Under a consent card whose answer could not be stored, beside a Retry. */
export const CONSENT_SAVE_FAILED_MESSAGE = 'Couldn’t save your choice. Please try again.';

export interface ConsentChoiceButtonsProps {
  onAllow: () => void;
  onNotNow: () => void;
  /** Read by screen readers: what Allow does. */
  allowHint: string;
  /** Read by screen readers: what Not now does. */
  notNowHint: string;
  /** An answer is being saved: both choices wait, and Allow says it is busy. */
  busy?: boolean;
}

/**
 * A consent's two answers, Allow and Not now (GOO-969, GOO-1102). Both take the one `choice` style
 * (analyticsConsentStyles.ts), so neither is the more prominent, and neither is preselected: the
 * person taps one. They stack so each keeps its full width at any text size. The caller decides
 * what each answer records.
 */
export function ConsentChoiceButtons({ onAllow, onNotNow, allowHint, notNowHint, busy = false }: ConsentChoiceButtonsProps) {
  const { colors, type } = useTheme();
  const styles = makeAnalyticsConsentStyles(colors);
  const choices = [
    { label: CONSENT_ALLOW_LABEL, onPress: onAllow, hint: allowHint },
    { label: CONSENT_NOT_NOW_LABEL, onPress: onNotNow, hint: notNowHint },
  ];
  return (
    <View style={styles.choices}>
      {choices.map((choice) => (
        <Pressable
          key={choice.label}
          accessibilityRole="button"
          accessibilityHint={choice.hint}
          accessibilityState={{ disabled: busy, busy: busy && choice.label === CONSENT_ALLOW_LABEL }}
          disabled={busy}
          onPress={choice.onPress}
          style={({ pressed }) => [styles.choice, pressed && styles.pressed, busy && styles.disabled]}
        >
          <Text style={[type.headline, styles.choiceText]}>{choice.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
