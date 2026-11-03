import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useReduceMotionLive } from '../../hooks/useReduceMotionLive';
import { useTheme } from '../../theme/ThemeContext';
import { JobStatusCard } from '../activity/JobStatusCard';
import {
  activityDrawerRowLabel,
  ACTIVITY_DRAWER_MAX_ROWS,
  activityDrawerDuration,
  activityDrawerFooterLabel,
  stageForJob,
} from './activityDrawerState';
import type { PipelineJob } from '../../data/pipeline';

interface ActivityDrawerProps {
  open: boolean;
  jobs: readonly PipelineJob[];
  onOpenJob: (id: string) => void;
  onSeeAll: () => void;
}

/**
 * The tap-to-expand activity panel. Deliberately NOT a gesture-driven sheet:
 * @gorhom/bottom-sheet is bottom-anchored and cannot serve a top drawer, so a
 * draggable version would mean hand-rolling snap physics and a backdrop, and a
 * downward drag near the top edge competes with the OS. Tap gives the whole
 * benefit (preview without a route push) with none of that.
 *
 * Motion is transform + opacity only: the panel slides down from under the bar
 * (translateY by its own measured height) inside a clipping container. The
 * container's height is NOT animated — it is the panel's natural height while open
 * or closing, and 0 once the close has finished, so a collapsed drawer neither
 * paints over nor intercepts touches on the screen below (the bar is absolute).
 *
 * The height is MEASURED, not computed from per-row constants. Rows are
 * JobStatusCards, whose height comes from that card's own padding, icon size and
 * progress track; a constant here would silently drift from them.
 */
export function ActivityDrawer({ open, jobs, onOpenJob, onSeeAll }: ActivityDrawerProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const visible = jobs.slice(0, ACTIVITY_DRAWER_MAX_ROWS);
  const footerLabel = activityDrawerFooterLabel(jobs.length);
  const duration = activityDrawerDuration(useReduceMotionLive());
  // Laid out at natural size even while clipped, because the clipped parent
  // constrains what is painted, not what the child measures.
  const [contentHeight, setContentHeight] = useState(0);
  // True once a close has finished animating; `open` always overrides it.
  const [closeSettled, setCloseSettled] = useState(!open);
  const clipped = closeSettled && !open;
  const progress = useSharedValue(open ? 1 : 0);

  useEffect(() => {
    if (open) setCloseSettled(false);
    progress.value = withTiming(open ? 1 : 0, { duration }, (finished) => {
      if (finished && !open) scheduleOnRN(setCloseSettled, true);
    });
  }, [open, duration, progress]);

  const animatedStyle = useAnimatedStyle(
    () => ({
      opacity: progress.value,
      transform: [{ translateY: (progress.value - 1) * contentHeight }],
    }),
    [contentHeight],
  );

  return (
    <View
      testID="activity-drawer"
      style={[styles.clip, clipped && styles.collapsed]}
      pointerEvents={open ? 'auto' : 'none'}
      // Clipping hides the rows visually but not from the accessibility tree —
      // without these, VoiceOver can still focus them.
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
    >
      <Animated.View
        style={[styles.panel, animatedStyle]}
        onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}
      >
        {visible.map((job) => (
          // A plain touchable, not PressableSurface: JobStatusCard already draws its
          // own background, border and radius, so wrapping it in another surface
          // renders a card inside a card.
          <TouchableOpacity
            key={job.id}
            onPress={() => onOpenJob(job.id)}
            activeOpacity={0.74}
            accessibilityLabel={activityDrawerRowLabel(job)}
            accessibilityHint="Opens job details"
            accessibilityRole="button"
            style={styles.row}
          >
            <JobStatusCard job={job} stage={stageForJob(job)} />
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          onPress={onSeeAll}
          activeOpacity={0.74}
          accessibilityLabel={footerLabel}
          accessibilityRole="button"
          style={styles.footer}
        >
          <Text style={styles.footerText}>{footerLabel}</Text>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    clip: { overflow: 'hidden' },
    collapsed: { height: 0 },
    panel: {
      // GOO-442: the one modal-panel fill. At `background` the drawer was
      // painted the canvas colour — "above the screen" looked like the screen.
      backgroundColor: colors.surfaceOverlay,
      borderBottomWidth: 1,
      borderBottomColor: colors.hairline,
    },
    row: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
    footer: { minHeight: HitTarget, alignItems: 'center', justifyContent: 'center' },
    // GOO-438: link-like footer action — informational text; accentDeep was
    // 2.82:1 on light surfaces, so it reads in accentText.
    footerText: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 13,
      fontWeight: '600',
      color: colors.accentText,
    },
  });
