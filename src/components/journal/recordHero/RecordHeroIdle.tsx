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
import { Typography } from '../../../design-tokens/typography';
import { useTheme } from '../../../theme/ThemeContext';
import { GoodPartsIcon } from '../../GoodPartsIcon';
import type { PromptOption } from '../promptGenerator';
import {
  nextPromptIndex,
  pagerMetrics,
  PROMPT_ROTATE_MS,
  shouldAutoRotate,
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
  const { pageWidth, peek } = pagerMetrics(width);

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

  return (
    <View style={styles.recordContent}>
      {canSwipe ? (
        <>
          <View style={styles.pager} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            <ScrollView
              ref={scrollRef}
              horizontal
              // snapToInterval rather than pagingEnabled: pagingEnabled snaps to the
              // FULL container width, which forces pages to be full width and leaves no
              // room to show the neighbours. Snapping to the page width instead is what
              // lets the next prompt sit visible at the edge (GOO-369).
              snapToInterval={pageWidth > 0 ? pageWidth : undefined}
              snapToAlignment="start"
              decelerationRate="fast"
              contentContainerStyle={{ paddingHorizontal: peek }}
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
                  style={[styles.page, { width: pageWidth }]}
                  // The peeking neighbours are decoration for everyone else, but to a
                  // screen reader they are two more prompts with no way to tell which one
                  // the mic will record. Only the selected page is exposed.
                  accessibilityElementsHidden={i !== index}
                  importantForAccessibility={i === index ? 'yes' : 'no-hide-descendants'}
                >
                  <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>{eyebrowFor(opt)}</Text>
                  <Text style={styles.promptHeadline}>{opt.text}</Text>
                </View>
              ))}
            </ScrollView>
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
      paddingHorizontal: 4,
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
