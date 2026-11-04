import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { Motion } from '../../design-tokens/motion';
import { useReduceMotionLive } from '../../hooks/useReduceMotionLive';
import { timingUnlessReduced } from '../../design-tokens/motionTiming';
import { peekActionSlots, type PendingPeekContent } from './peekSurfaceState';
import { CollectionConsentNoteAuto } from '../consent/CollectionConsentNote';
import { COLLECTION_NOTE_COPY } from '../consent/collectionNoteCopy';

/** Button text and its screen-reader label, which differ for Retry. */
const PRIMARY_ACTIONS = {
  retry: { text: 'Retry', a11yLabel: 'Retry transcription' },
  ok: { text: 'OK', a11yLabel: 'OK' },
} as const;

interface PendingTakePeekProps {
  content: PendingPeekContent;
  /** Re-enqueue the take's on-disk WAV. */
  onRetry: (jobId: string) => void;
  /** Delete the WAV and drop the take. */
  onDiscard: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
}

/** How wide the travelling shimmer is, as a fraction of the track. */
const SHIMMER_WIDTH_RATIO = 0.4;

/**
 * The peek region's pending-take panel: what happened to the recording the user
 * just finished, and — when it failed — the two controls that are the only way
 * back from it.
 *
 * Taller than the job strip on purpose. This surface has to hold a status line, a
 * reason, and two buttons at a real tap size; squeezing that into the one-line
 * strip would either drop the controls or make them too small to hit.
 *
 * What it says and which controls it offers are decided in `peekSurfaceState.ts`
 * so they are covered by tests; this file only renders and animates.
 */
export function PendingTakePeek({ content, onRetry, onDiscard, onDismiss }: PendingTakePeekProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  // The live hook, not Reanimated's useReducedMotion (captured at launch, never updates).
  const reduceMotion = useReduceMotionLive();
  const shimmer = useSharedValue(0);
  // Measured rather than expressed as a percentage. `translateX` accepts a
  // percentage string in React Native's own types, but that resolution happens in
  // RN's style processing, not inside a Reanimated worklet — so a percentage here
  // risks a shimmer that never moves, which reads as a FROZEN progress bar and is
  // worse than showing no bar at all. Points are unambiguous on both threads.
  const [trackWidth, setTrackWidth] = useState(0);

  // goodparts-jss (MOT-02): the take the user just stopped enters here as the recording sheet
  // slides away below. A shared value on this panel's own opacity and offset only: GOO-368 rules
  // out Reanimated layout animations inside the absolute top bar, and the peek wrapper's
  // measured height must stay instant so the screens below pad by it on the first frame. Once,
  // on mount: a take going from transcribing to failed is the same panel and does not re-enter.
  const entered = useSharedValue(0);
  useEffect(() => {
    const entrance = timingUnlessReduced(reduceMotion, Motion.gentle);
    entered.value = entrance
      ? withTiming(1, { duration: entrance.duration, easing: Easing.out(Easing.cubic) })
      : 1;
  }, [reduceMotion, entered]);
  const entranceStyle = useAnimatedStyle(() => ({
    opacity: entered.value,
    transform: [{ translateY: (entered.value - 1) * Spacing.sm }],
  }));

  // The cleanup is not optional: `withRepeat(..., -1)` runs on the UI thread until
  // something cancels it, and this panel is NOT remounted when a take goes from
  // transcribing to failed (both are the same peek occupant, so React keeps the
  // instance). Without it the effect would re-run with `indeterminate: false`,
  // hide the track, and leave the old loop driving the shared value forever.
  useEffect(() => {
    // `!== false`: a pending check (null) keeps the shimmer still.
    if (!content.indeterminate || reduceMotion !== false || trackWidth === 0) return;
    shimmer.value = 0;
    shimmer.value = withRepeat(
      withTiming(1, { duration: Motion.breathe, easing: Easing.inOut(Easing.quad) }),
      -1,
      false,
    );
    return () => cancelAnimation(shimmer);
  }, [content.indeterminate, reduceMotion, trackWidth, shimmer]);

  // Sweeps from fully off the left edge to fully off the right; `overflow: hidden`
  // on the track clips both ends. It reads as motion without implying a
  // percentage — there is none to imply.
  const shimmerStyle = useAnimatedStyle(() => {
    const width = trackWidth * SHIMMER_WIDTH_RATIO;
    return { transform: [{ translateX: -width + shimmer.value * (trackWidth + width) }] };
  });

  const slots = peekActionSlots(content.controls);
  // A cleanly purged take is a normal outcome, not an error — it must not take the
  // error accent. Everything still awaiting real recovery does.
  const isFailed = content.status === 'failed' && content.controls !== 'dismiss';
  const countLabel = content.extraCount > 0 ? ` · ${content.extraCount} more` : '';

  return (
    // Deliberately not an `accessible` container: grouping the panel would make it
    // one focus target and take Retry and Discard out of the accessibility tree,
    // stranding a screen-reader user with no way to recover a failed take.
    <Animated.View testID="pending-take-peek" style={[styles.panel, entranceStyle]}>
      <View style={styles.statusRow}>
        {/* Decorative status dot — the label beside it carries the state in text, so
            the fill accent is fine here (WCAG 1.4.3 decoration; GOO-438). */}
        <View style={[styles.dot, { backgroundColor: isFailed ? colors.error : colors.accent }]} />
        <Text style={styles.label} numberOfLines={1}>
          {content.label}
          {countLabel}
        </Text>
      </View>

      {content.detail && (
        <Text style={styles.detail} numberOfLines={content.controls === 'dismiss' ? undefined : 2}>
          {content.detail}
        </Text>
      )}

      {content.indeterminate && (
        <View
          style={styles.track}
          onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Animated.View
            style={[
              styles.shimmer,
              {
                backgroundColor: colors.accent,
                width: trackWidth * SHIMMER_WIDTH_RATIO,
              },
              shimmerStyle,
            ]}
          />
        </View>
      )}

      {/* A take waiting for the collection grant (GOO-918): the note says it is on the phone and
          offers the switch inline. Turning it on resumes the take; nothing opens over the app. */}
      {slots.primary === 'consent' && <CollectionConsentNoteAuto missingMessage={COLLECTION_NOTE_COPY.missingRecording} />}

      {(slots.primary || slots.showDiscard) && (
        <View style={slots.primary && slots.primary !== 'consent' && slots.showDiscard ? styles.actionRow : undefined}>
          {slots.primary && slots.primary !== 'consent' && (
            <TouchableOpacity
              onPress={() => {
                if (slots.primary === 'ok') onDismiss(content.jobId);
                else onRetry(content.jobId);
              }}
              activeOpacity={0.74}
              accessibilityRole="button"
              accessibilityLabel={PRIMARY_ACTIONS[slots.primary].a11yLabel}
              style={[styles.action, { backgroundColor: colors.accent }]}
            >
              <Text style={[styles.actionText, { color: colors.textOnAccent }]}>
                {PRIMARY_ACTIONS[slots.primary].text}
              </Text>
            </TouchableOpacity>
          )}
          {slots.showDiscard && (
            <TouchableOpacity
              onPress={() => onDiscard(content.jobId)}
              activeOpacity={0.74}
              accessibilityRole="button"
              accessibilityLabel="Discard recording"
              style={[styles.action, styles.actionGhost, { borderColor: colors.hairline }]}
            >
              <Text style={[styles.actionText, { color: colors.textSecondary }]}>Discard</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </Animated.View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors'], type: ReturnType<typeof useTheme>['type']) =>
  StyleSheet.create({
    panel: {
      paddingHorizontal: Spacing.xl,
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.md,
      gap: Spacing.sm,
      backgroundColor: colors.surfaceCard,
      borderBottomWidth: 1,
      borderBottomColor: colors.hairline,
    },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    dot: { width: 7, height: 7, borderRadius: 4 },
    label: { ...type.footnote, fontFamily: FontFamilies.sansBold, fontWeight: '700', color: colors.textPrimary, flexShrink: 1, fontVariant: ['tabular-nums'] },
    detail: { ...type.caption, color: colors.textSecondary },
    track: {
      height: 3,
      borderRadius: 2,
      backgroundColor: colors.hairline,
      overflow: 'hidden',
    },
    shimmer: { height: 3, borderRadius: 2 },
    actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.xs },
    action: {
      minHeight: HitTarget,
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionGhost: { backgroundColor: 'transparent', borderWidth: 1 },
    actionText: { ...type.callout, fontFamily: FontFamilies.sansBold, fontWeight: '700' },
  });
