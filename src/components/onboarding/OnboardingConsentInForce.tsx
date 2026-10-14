import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { makeAnalyticsConsentStyles } from '../consent/analyticsConsentStyles';

/** Under a consent card whose grant is already recorded (Back from a later step). */
export const ONBOARDING_IN_FORCE_CAPTION = 'On. You can turn this off in Settings › Privacy & data.';
export const ONBOARDING_IN_FORCE_CONTINUE_LABEL = 'Continue';

/**
 * What a consent card shows in place of Allow and Not now once its grant is in force (GOO-1102):
 * the step remounts on Back from a later step, after it was answered. The card never records the
 * grant again, and offers no Not now that could look like it undid one. Turning it off is a real
 * revoke (for collection, a withdrawal), which lives in Settings › Privacy & data.
 */
export function OnboardingConsentInForce({ onContinue }: { onContinue: () => void }) {
  const { colors, type } = useTheme();
  const styles = makeAnalyticsConsentStyles(colors);
  return (
    <View>
      <Text style={[type.caption, { color: colors.textSecondary }]}>{ONBOARDING_IN_FORCE_CAPTION}</Text>
      <View style={styles.choices}>
        <Pressable
          accessibilityRole="button"
          onPress={onContinue}
          style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
        >
          <Text style={[type.headline, styles.choiceText]}>{ONBOARDING_IN_FORCE_CONTINUE_LABEL}</Text>
        </Pressable>
      </View>
    </View>
  );
}
