import { Linking, Pressable, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../services/analyticsDisclosure';
import { HEALTH_PRIVACY_URL } from '../../services/cloudDisclosure';
import { addAppBreadcrumb } from '../../services/sentry';
import { displayUrl } from './cloudDisclosureStyles';
import { makeAnalyticsConsentStyles } from './analyticsConsentStyles';

export const ANALYTICS_ALLOW_LABEL = 'Allow';
export const ANALYTICS_NOT_NOW_LABEL = 'Not now';

interface AnalyticsConsentChoiceProps {
  onAllow: () => void;
  onNotNow: () => void;
  /** An answer is being saved: both choices wait, and Allow says it is busy. */
  busy?: boolean;
}

function openHealthPrivacy() {
  Linking.openURL(HEALTH_PRIVACY_URL).catch((e: unknown) => {
    addAppBreadcrumb(
      'consent',
      'could not open health privacy notice',
      { error: e instanceof Error ? e.message : String(e) },
      'warning',
    );
  });
}

/**
 * The analytics disclosure Nick signed (GOO-969), word for word, and its two answers. Allow and
 * Not now share one style, so neither is the more prominent (analyticsConsentStyles.ts), and they
 * stack so each keeps its full width at any text size. Used by the Privacy & data toggle and the
 * ask after a claim (onboarding uses a toggle row, GOO-918); the caller decides what each answer does.
 */
export function AnalyticsConsentChoice({ onAllow, onNotNow, busy = false }: AnalyticsConsentChoiceProps) {
  const { colors, type } = useTheme();
  const styles = makeAnalyticsConsentStyles(colors);
  const choices = [
    { label: ANALYTICS_ALLOW_LABEL, onPress: onAllow, hint: 'Sends the usage events listed above to PostHog.' },
    { label: ANALYTICS_NOT_NOW_LABEL, onPress: onNotNow, hint: 'Sends nothing. You can turn analytics on later in Settings.' },
  ];
  return (
    <View>
      <Text selectable style={[type.body, styles.body]}>
        {ANALYTICS_DISCLOSURE_TEXT}
      </Text>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={displayUrl(HEALTH_PRIVACY_URL)}
        onPress={openHealthPrivacy}
        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      >
        <Text style={[type.body, styles.linkText]}>{displayUrl(HEALTH_PRIVACY_URL)}</Text>
      </Pressable>
      <View style={styles.choices}>
        {choices.map((choice) => (
          <Pressable
            key={choice.label}
            accessibilityRole="button"
            accessibilityHint={choice.hint}
            accessibilityState={{ disabled: busy, busy: busy && choice.label === ANALYTICS_ALLOW_LABEL }}
            disabled={busy}
            onPress={choice.onPress}
            style={({ pressed }) => [styles.choice, pressed && styles.pressed, busy && styles.disabled]}
          >
            <Text style={[type.headline, styles.choiceText]}>{choice.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
