import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { Motion } from '../../design-tokens/motion';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { JobStatusCard } from '../activity/JobStatusCard';
import {
  ACTIVITY_DRAWER_MAX_ROWS,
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
 * The open height is MEASURED, not computed from per-row constants. Rows are
 * JobStatusCards, whose height comes from that card's own padding, icon size and
 * progress track. A constant here would have to track those numbers from another
 * module, and would silently clip rows against `overflow: 'hidden'` the moment
 * any of them changed.
 */
export function ActivityDrawer({ open, jobs, onOpenJob, onSeeAll }: ActivityDrawerProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const visible = jobs.slice(0, ACTIVITY_DRAWER_MAX_ROWS);
  const footerLabel = activityDrawerFooterLabel(jobs.length);
  // Laid out at natural size even while the drawer is collapsed, because the
  // clipped parent constrains what is painted, not what the child measures.
  const [contentHeight, setContentHeight] = useState(0);

  const animatedStyle = useAnimatedStyle(() => ({
    height: withTiming(open ? contentHeight : 0, { duration: Motion.gentle }),
    opacity: withTiming(open ? 1 : 0, { duration: Motion.fast }),
  }));

  return (
    <Animated.View
      style={[styles.drawer, animatedStyle]}
      pointerEvents={open ? 'auto' : 'none'}
      // Collapsing to height 0 hides the rows visually but not from the
      // accessibility tree — without these, VoiceOver can still focus them.
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
    >
      <View onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}>
        {visible.map((job) => (
          // A plain touchable, not PressableSurface: JobStatusCard already draws its
          // own background, border and radius, so wrapping it in another surface
          // renders a card inside a card.
          <TouchableOpacity
            key={job.id}
            onPress={() => onOpenJob(job.id)}
            activeOpacity={0.74}
            accessibilityLabel={`Open background job: ${job.title}`}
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
      </View>
    </Animated.View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    drawer: {
      overflow: 'hidden',
      // GOO-442: the one modal-panel fill. At `background` the drawer was
      // painted the canvas colour — "above the screen" looked like the screen.
      backgroundColor: colors.surfaceOverlay,
      borderBottomWidth: 1,
      borderBottomColor: colors.hairline,
    },
    row: { paddingHorizontal: 18, paddingTop: 10 },
    footer: { height: 44, alignItems: 'center', justifyContent: 'center' },
    // GOO-438: link-like footer action — informational text; accentDeep was
    // 2.82:1 on light surfaces, so it reads in accentText.
    footerText: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 13,
      fontWeight: '600',
      color: colors.accentText,
    },
  });
