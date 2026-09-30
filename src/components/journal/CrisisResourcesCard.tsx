/**
 * The crisis resources card on the entry detail screen (GOO-649, decision 019).
 *
 * Renders nothing unless detectCrisisSignal flags one of `texts` (CrisisResourcesPanel renders
 * the same resources unconditionally). It cannot be dismissed and
 * nothing is stored, counted or reported. Do NOT add a `sentry-label` prop or a
 * `displayName` here: either would put a name into Sentry's touch breadcrumbs.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CRISIS_RESOURCES } from '../../data/crisisResources';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { detectCrisisSignal } from '../../services/crisisSignal';
import { openCrisisResource } from '../../services/crisisResourceLink';
import { createLinkTaps } from '../../services/openExternalLink';
import { useTheme } from '../../theme/ThemeContext';
import { SurfaceCard } from '../primitives';

interface CrisisResourcesCardProps {
  texts: readonly (string | null | undefined)[];
}

export function CrisisResourcesCard({ texts }: CrisisResourcesCardProps) {
  if (!detectCrisisSignal(texts).detected) return null;
  return <CrisisResourcesPanel />;
}

/**
 * The resources themselves, shown unconditionally. For a caller that has already decided they
 * belong on screen, such as recall's support outcome (GOO-788), whose crisis signal may have come
 * from a composed answer that must not be passed here as text.
 */
export function CrisisResourcesPanel() {
  const { colors, type } = useTheme();
  const [openFailed, setOpenFailed] = useState(false);
  const [linkTaps] = useState(() => createLinkTaps(openCrisisResource));

  // Latest tap wins: a tap that a later tap superseded stays quiet, so its late 'failed'
  // can't turn the fallback on over a tap that already succeeded. Nothing is written after
  // unmount either, so a pending open resolving after the screen goes away is a no-op.
  useEffect(() => linkTaps.cancel, [linkTaps]);

  const open = (url: string) => {
    setOpenFailed(false);
    void linkTaps.open(url).then((outcome) => {
      if (outcome === 'failed') setOpenFailed(true);
    });
  };

  return (
    <SurfaceCard style={styles.card}>
      <Text style={type.headline} accessibilityRole="header">
        {CRISIS_RESOURCES.heading}
      </Text>
      <Text style={[type.body, styles.body]}>{CRISIS_RESOURCES.body}</Text>
      <View style={styles.actions}>
        {CRISIS_RESOURCES.actions.map((action) => (
          <TouchableOpacity
            key={action.key}
            activeOpacity={ActiveOpacity}
            onPress={() => open(action.url)}
            style={styles.action}
            accessibilityRole="button"
            accessibilityLabel={action.accessibilityLabel}
          >
            <Text style={[type.headline, { color: colors.accentText }]}>{action.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {openFailed && (
        <Text
          style={[type.subheadline, styles.fallback]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {CRISIS_RESOURCES.fallback}
        </Text>
      )}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: Spacing.xl, padding: Spacing.cardPadding },
  body: { marginTop: Spacing.sm },
  actions: { marginTop: Spacing.md, flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.lg },
  action: { minHeight: HitTarget, justifyContent: 'center' },
  fallback: { marginTop: Spacing.sm },
});
