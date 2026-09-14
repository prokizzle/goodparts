import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useJournalStore } from '../../store/journalStore';
import { useRecording } from '../recording/RecordingProvider';
import { useTheme } from '../../theme/ThemeContext';
import { Motion } from '../../design-tokens/motion';
import { HitTarget, Radius, Shadow, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ZIndex } from '../../design-tokens/zIndex';
import { useReduceMotionLive } from '../../hooks/useReduceMotionLive';
import { markFirstCompletionSeen } from '../../services/firstCompletionSeen';
import {
  effectiveEntryStatuses,
  eligibleHandoffIds,
  foregroundHandoffReducer,
  handoffContent,
  INITIAL_FOREGROUND_HANDOFF_STATE,
  presentableHandoffIds,
} from './foregroundHandoffState';

const COALESCE_MS = 700;
const VISIBLE_MS = 6000;

interface HandoffContextValue {
  entryIds: string[];
  dismiss: () => void;
  setBlocked: (blocked: boolean) => void;
}

const HandoffContext = createContext<HandoffContextValue | null>(null);

export function ForegroundHandoffProvider({ children }: { children: ReactNode }) {
  const entries = useJournalStore((state) => state.entries);
  const liveStatuses = useJournalStore((state) => state.pipelineStatuses);
  const pathname = usePathname();
  const [appState, setAppState] = useState(AppState.currentState);
  const [blocked, setBlocked] = useState(true);
  const [queue, dispatch] = useReducer(
    foregroundHandoffReducer,
    INITIAL_FOREGROUND_HANDOFF_STATE,
  );
  const statuses = useMemo(
    () => effectiveEntryStatuses(entries, liveStatuses),
    [entries, liveStatuses],
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    dispatch({ type: 'statuses', statuses, active: appState === 'active', pathname });
  }, [appState, pathname, statuses]);

  useEffect(() => {
    if (!queue.pending.length || queue.ready) return;
    const timer = setTimeout(() => dispatch({ type: 'coalesce' }), COALESCE_MS);
    return () => clearTimeout(timer);
  }, [queue.pending, queue.ready]);

  const dismiss = useCallback(() => {
    dispatch({ type: 'dismiss' });
  }, []);
  const value = useMemo(
    () => ({
      entryIds: presentableHandoffIds(
        queue.pending,
        queue.ready,
        blocked,
        appState === 'active',
      ),
      dismiss,
      setBlocked,
    }),
    [appState, blocked, dismiss, queue.pending, queue.ready],
  );

  return <HandoffContext.Provider value={value}>{children}</HandoffContext.Provider>;
}

export function ForegroundHandoffPresenter() {
  const handoff = useContext(HandoffContext);
  const { handoffBlocked } = useRecording();
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const progress = useRef(new Animated.Value(0)).current;
  // Live: a one-shot isReduceMotionEnabled read missed a setting changed while running.
  // `null` (not yet known) is treated as reduced so nothing slides in before the OS answers.
  const reduceMotion = useReduceMotionLive() !== false;
  const entryIds = handoff?.entryIds;
  const dismiss = handoff?.dismiss;
  const setBlocked = handoff?.setBlocked;

  useEffect(() => {
    if (!setBlocked) return;
    setBlocked(handoffBlocked);
    return () => setBlocked(true);
  }, [setBlocked, handoffBlocked]);

  const visibleIds = useMemo(
    () => eligibleHandoffIds(entryIds ?? [], pathname),
    [entryIds, pathname],
  );
  const content = useMemo(
    () => (visibleIds.length ? handoffContent(visibleIds) : null),
    [visibleIds],
  );

  useEffect(() => {
    if (entryIds?.length && !visibleIds.length) dismiss?.();
  }, [dismiss, entryIds?.length, visibleIds.length]);

  useEffect(() => {
    if (!content) return;
    // This is the same teaching moment as Journal's older one-time auto-open. Burning its
    // flag here prevents that screen from handing off the same first completion again.
    void markFirstCompletionSeen().catch(() => {});
    AccessibilityInfo.announceForAccessibility(content.title);
  }, [content]);

  // Separate from the announcement so a live Reduce Motion change re-evaluates the
  // entrance without announcing the same handoff twice.
  useEffect(() => {
    if (!content) return;
    progress.setValue(reduceMotion ? 1 : 0);
    if (reduceMotion) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: Motion.gentle,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [content, progress, reduceMotion]);

  useEffect(() => {
    if (!content || !dismiss) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const schedule = (duration: number) => {
      if (active) timer = setTimeout(dismiss, duration);
    };
    void AccessibilityInfo.getRecommendedTimeoutMillis(VISIBLE_MS).then(schedule, () => {
      schedule(VISIBLE_MS);
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [content, dismiss]);

  if (!content || !handoff) return null;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.position,
        {
          top: insets.top + Spacing.sm,
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [-Spacing.xxl, 0],
              }),
            },
          ],
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={content.accessibilityLabel}
        accessibilityHint={content.accessibilityHint}
        onPress={() => {
          handoff.dismiss();
          router.push(content.route);
        }}
        style={({ pressed }) => [
          styles.surface,
          Shadow.toast,
          {
            // GOO-449: notification chrome floats — in dark the FILL carries
            // that (Shadow.toast renders sub-JND there, GOO-436).
            backgroundColor: colors.surfaceFloating,
            borderColor: colors.hairline,
            opacity: pressed ? 0.88 : 1,
          },
        ]}
      >
        <View style={styles.copy}>
          <Text style={[type.headline, { color: colors.textPrimary }]}>
            {content.title}
          </Text>
        </View>
        {/* GOO-438: link-like action label — informational text; accentDeep was
            2.82:1 on light surfaces, so it reads in accentText. */}
        <Text style={[type.subheadline, styles.action, { color: colors.accentText }]}>
          {content.action}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  position: {
    position: 'absolute',
    left: Spacing.screenHorizontal,
    right: Spacing.screenHorizontal,
    zIndex: ZIndex.toast,
  },
  surface: {
    minHeight: HitTarget,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  copy: { flex: 1, paddingRight: Spacing.md },
  action: { fontFamily: FontFamilies.sansBold },
});
