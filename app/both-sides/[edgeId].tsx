import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme/ThemeContext';
import { HitTarget, Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { useJournalStore } from '../../src/store/journalStore';
import { accountDataKey } from '../../src/hooks/useResetOnAccountChange';
import { useKeyedLoad } from '../../src/hooks/useKeyedLoad';
import { USE_SUPABASE } from '../../src/supabase/config';
import { getSystemEdges } from '../../src/supabase/systemEdges';
import { SYSTEM_BOTH_SIDES_COPY } from '../../src/data/systemBothSidesCopy';
import type { BothSidesStep } from '../../src/components/system/systemHandoffs';
import { bothSidesFrom, bothSidesNeeded, bothSidesStepView } from '../../src/components/system/bothSidesSequence';
import { VisitBack } from '../../src/components/visit/VisitNotice';
import { tooBlendedOffer } from '../../src/components/system/tooBlended';
import { TooBlendedButton } from '../../src/components/system/TooBlendedButton';

/**
 * Both sides of a polarized pair (GOO-979): each side's prompts in turn, one per step with Next,
 * then a closing reflection prompt with Done. Every prompt is read-only: there is no input, and
 * nothing here saves.
 *
 * The route carries the edge id only; the names come from re-reading the edge. While that read
 * runs, after it fails, or when the edge is gone, the screen offers Back alone. An account change
 * starts the screen again, so no step of the previous account's pair outlives it.
 */
export default function BothSidesRoute() {
  const { edgeId } = useLocalSearchParams<{ edgeId: string }>();
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  return <BothSidesScreen key={`${edgeId}#${accountKey}`} edgeId={edgeId} />;
}

function BothSidesScreen({ edgeId }: { edgeId: string }) {
  const { colors, type } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const needed = USE_SUPABASE && bothSidesNeeded();
  const edges = useKeyedLoad(needed ? edgeId : undefined, getSystemEdges, needed);
  // The first steps seen are held, so a later read cannot take the pair away mid-way.
  const live = bothSidesFrom(edges.view, edgeId);
  const [held, setHeld] = useState<BothSidesStep[] | null>(null);
  if (held === null && live !== null) setHeld(live);
  const steps = held ?? live;
  const [index, setIndex] = useState(0);
  // Opened by a link, there is no screen under it to go back to.
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/system');
  };

  const step = steps ? bothSidesStepView(steps, index) : null;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.xxxl }]}
    >
      <VisitBack onPress={leave} />
      {step ? (
        <>
          <Text accessibilityRole="header" style={[type.title2, styles.title]}>{SYSTEM_BOTH_SIDES_COPY.title}</Text>
          <Text style={[type.title3, styles.prompt]}>{step.prompt}</Text>
          {/* Nothing here is written, so the offer stays for every step. */}
          <TooBlendedButton offer={tooBlendedOffer(true, false)} />
          <TouchableOpacity
            activeOpacity={ActiveOpacity}
            style={styles.action}
            accessibilityRole="button"
            accessibilityLabel={step.action}
            onPress={() => (step.last ? leave() : setIndex(index + 1))}
          >
            <Text style={[type.callout, { color: colors.accentText }]}>{step.action}</Text>
          </TouchableOpacity>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.screenHorizontal },
  title: { marginTop: Spacing.xxl },
  prompt: { marginTop: Spacing.lg },
  action: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start', marginTop: Spacing.lg },
});
