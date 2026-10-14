import { Linking, Pressable, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../services/analyticsDisclosure';
import { HEALTH_PRIVACY_URL } from '../../services/cloudDisclosure';
import { addAppBreadcrumb } from '../../services/sentry';
import { displayUrl } from './cloudDisclosureStyles';
import { makeAnalyticsConsentStyles } from './analyticsConsentStyles';
import { CONSENT_ALLOW_LABEL, CONSENT_NOT_NOW_LABEL, ConsentChoiceButtons } from './ConsentChoiceButtons';

export const ANALYTICS_ALLOW_LABEL = CONSENT_ALLOW_LABEL;
export const ANALYTICS_NOT_NOW_LABEL = CONSENT_NOT_NOW_LABEL;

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
 * Not now share one style, so neither is the more prominent (ConsentChoiceButtons). Used by the
 * onboarding analytics card (GOO-1102), the Privacy & data toggle and the ask after a claim or a new
 * disclosure version; the caller decides what each answer does.
 */
export function AnalyticsConsentChoice({ onAllow, onNotNow, busy = false }: AnalyticsConsentChoiceProps) {
  const { colors, type } = useTheme();
  const styles = makeAnalyticsConsentStyles(colors);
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
      <ConsentChoiceButtons
        busy={busy}
        onAllow={onAllow}
        onNotNow={onNotNow}
        allowHint="Sends the usage events listed above to PostHog."
        notNowHint="Sends nothing. You can turn analytics on later in Settings."
      />
    </View>
  );
}
