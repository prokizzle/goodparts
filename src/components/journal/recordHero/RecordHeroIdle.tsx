import { useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { HitTarget } from '../../../design-tokens/spacing';
import { Typography } from '../../../design-tokens/typography';
import { useTheme } from '../../../theme/ThemeContext';
import { GoodPartsIcon } from '../../GoodPartsIcon';
import type { PromptOption } from '../promptGenerator';
import {
  CHEVRON_GUTTER,
  chevronVisibility,
  nextPromptIndex,
  pagerMetrics,
  PROMPT_ROTATE_MS,
  shouldAutoRotate,
  stepPromptIndex,
} from './promptPagerState';

interface RecordHeroIdleProps {
  /** Swipeable prompt options; options[index] is recorded on the mic tap (GOO-316). */
  options: PromptOption[];
  index: number;
  onIndexChange: (index: number) => void;
  /** Record the selected prompt (attaches its id when a server prompt). */
  onPress: () => void;
  /** Record a free, prompt-less entry ("or just speak freely"). */
  onRecordFree: () => void;
}

const eyebrowFor = (opt: PromptOption | undefined) =>
  opt && opt.id !== null ? 'A GENTLE PROMPT' : "WHAT'S HERE RIGHT NOW?";

export function RecordHeroIdle({ options, index, onIndexChange, onPress, onRecordFree }: RecordHeroIdleProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const scrollRef = useRef<ScrollView>(null);
  // Seed with the window width so the first paint renders full-width pages instead
  // of zero-width (invisible) ones; onLayout corrects it to the card's exact width
  // a frame later. Avoids a flash of blank pager on mount.
  const [width, setWidth] = useState(() => Dimensions.get('window').width);
  const selected = options[index] ?? options[0];
  const isServerPrompt = selected?.id != null;
  const canSwipe = options.length > 1;
  const { pageWidth, gutter } = pagerMetrics(width);
  const chevrons = chevronVisibility(index, options.length);

  // Latched, never cleared: see shouldAutoRotate. Once the user has chosen a prompt the
  // card must hold still, because the mic records whichever one is showing.
  const [hasInteracted, setHasInteracted] = useState(false);
  const reduceMotion = useReducedMotion();
  const autoRotate = shouldAutoRotate({ count: options.length, hasInteracted, reduceMotion });

  // Keep the pager aligned to the selected index when it changes externally (e.g.
  // the pool shrank after a prompt retired, GOO-318) or after the width is known.
  useEffect(() => {
    if (pageWidth > 0) scrollRef.current?.scrollTo({ x: index * pageWidth, animated: false });
  }, [index, pageWidth]);

  // Advance on a timer so a user who never discovers the swipe still sees more than one
  // prompt. Depends on `index` so the interval restarts from each new prompt rather than
  // running down while the user reads (GOO-369).
  useEffect(() => {
    if (!autoRotate) return;
    const timer = setTimeout(() => {
      onIndexChange(nextPromptIndex(index, options.length));
    }, PROMPT_ROTATE_MS);
    return () => clearTimeout(timer);
  }, [autoRotate, index, options.length, onIndexChange]);

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (pageWidth <= 0) return;
    const i = Math.round(e.nativeEvent.contentOffset.x / pageWidth);
    if (i !== index && i >= 0 && i < options.length) onIndexChange(i);
  };

  // A chevron tap is the user taking over, exactly as a swipe is — same latch, for the
  // same reason. The mic records options[index], so once they are choosing, the card must
  // stop choosing for them.
  const step = (delta: number) => {
    setHasInteracted(true);
    const next = stepPromptIndex(index, options.length, delta);
    if (next !== index) onIndexChange(next);
  };

  return (
    <View style={styles.recordContent}>
      {canSwipe ? (
        <>
          <View style={styles.pager} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            <ScrollView
              ref={scrollRef}
              horizontal
              pagingEnabled
              decelerationRate="fast"
              showsHorizontalScrollIndicator={false}
              // Any touch is the user taking over. Latched here rather than on momentum
              // end so a drag that settles back on the same prompt still counts — they
              // have engaged with the pager either way.
              onScrollBeginDrag={() => setHasInteracted(true)}
              onMomentumScrollEnd={onMomentumEnd}
            >
              {options.map((opt, i) => (
                <View
                  key={opt.id ?? 'fallback'}
                  style={[styles.page, { width: pageWidth, paddingHorizontal: gutter }]}
                  // Off-screen pages are, to a screen reader, more prompts with no way to
                  // tell which one the mic will record. Only the selected page is exposed;
                  // the chevrons below are how VoiceOver moves between them.
                  accessibilityElementsHidden={i !== index}
                  importantForAccessibility={i === index ? 'yes' : 'no-hide-descendants'}
                >
                  <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>{eyebrowFor(opt)}</Text>
                  <Text style={styles.promptHeadline}>{opt.text}</Text>
                </View>
              ))}
            </ScrollView>
            {/* Overlaid rather than laid out in a row: the gutter that keeps them off the
                text is reserved on the page itself and never changes, so a chevron
                appearing or disappearing at either end cannot re-wrap the prompt under the
                reader. Absent chevrons leave the ScrollView exposed underneath, so the
                swipe still works in that strip. */}
            {chevrons.left && (
              <TouchableOpacity
                onPress={() => step(-1)}
                style={[styles.chevron, styles.chevronLeft]}
                activeOpacity={0.6}
                accessibilityLabel="Previous prompt"
                accessibilityRole="button"
              >
                <GoodPartsIcon name="chevronLeft" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
            {chevrons.right && (
              <TouchableOpacity
                onPress={() => step(1)}
                style={[styles.chevron, styles.chevronRight]}
                activeOpacity={0.6}
                accessibilityLabel="Next prompt"
                accessibilityRole="button"
              >
                <GoodPartsIcon name="chevronRight" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
          {/* The active dot is an elongated pill rather than a larger circle. Equal dots
              read as a row of decoration — the report's "they also look like they could
              be a design separator" — while one stretched marker among circles is the
              shape people already know as pagination. */}
          <View style={styles.dots}>
            {options.map((opt, i) => (
              <View
                key={opt.id ?? 'fallback'}
                style={[
                  styles.dot,
                  i === index && styles.dotActive,
                  { backgroundColor: i === index ? colors.accent : colors.hairline },
                ]}
              />
            ))}
          </View>
        </>
      ) : (
        <>
          <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>{eyebrowFor(selected)}</Text>
          <Text style={styles.promptHeadline}>{selected?.text ?? ''}</Text>
        </>
      )}
      <TouchableOpacity
        onPress={onPress}
        style={styles.recordOrb}
        activeOpacity={0.86}
        accessibilityLabel={isServerPrompt ? 'Record a response to this prompt' : 'Start recording'}
        accessibilityRole="button"
      >
        <GoodPartsIcon name="micFill" size={26} color={colors.white} />
      </TouchableOpacity>
      {isServerPrompt && (
        <TouchableOpacity
          onPress={onRecordFree}
          activeOpacity={0.7}
          style={styles.freeLink}
          accessibilityLabel="Record a free entry instead"
          accessibilityRole="button"
        >
          <Text style={styles.freeLinkText}>or just speak freely →</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    recordContent: {
      alignItems: 'center',
    },
    pager: {
      alignSelf: 'stretch',
    },
    page: {
      alignItems: 'center',
    },
    chevron: {
      position: 'absolute',
      // Pinned to the eyebrow-plus-headline band rather than centred on the pager, so the
      // chevrons sit level with the prompt they move between.
      top: 0,
      bottom: 0,
      width: HitTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chevronLeft: {
      // Nudged outward by the difference between the touch target and the gutter, so the
      // 44pt tap area stays honest while the glyph still reads as sitting in the margin.
      left: -(HitTarget - CHEVRON_GUTTER) / 2,
    },
    chevronRight: {
      right: -(HitTarget - CHEVRON_GUTTER) / 2,
    },
    promptHeadline: {
      fontFamily: Typography.title2.fontFamily,
      fontSize: 19,
      lineHeight: 25,
      color: colors.textPrimary,
      textAlign: 'center',
      marginTop: 6,
      marginBottom: 14,
    },
    dots: {
      flexDirection: 'row',
      gap: 6,
      marginBottom: 14,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    dotActive: {
      width: 18,
    },
    recordOrb: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: colors.accentDeep,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.accentDeep,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.28,
      shadowRadius: 14,
    },
    freeLink: {
      minHeight: 28,
      marginTop: 14,
      justifyContent: 'center',
    },
    freeLinkText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
  });
