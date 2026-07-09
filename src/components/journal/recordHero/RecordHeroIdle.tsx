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
import { Typography } from '../../../design-tokens/typography';
import { useTheme } from '../../../theme/ThemeContext';
import { GoodPartsIcon } from '../../GoodPartsIcon';
import type { PromptOption } from '../promptGenerator';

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

  // Keep the pager aligned to the selected index when it changes externally (e.g.
  // the pool shrank after a prompt retired, GOO-318) or after the width is known.
  useEffect(() => {
    if (width > 0) scrollRef.current?.scrollTo({ x: index * width, animated: false });
  }, [index, width]);

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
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
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={onMomentumEnd}
            >
              {options.map((opt) => (
                <View key={opt.id ?? 'fallback'} style={[styles.page, { width }]}>
                  <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>{eyebrowFor(opt)}</Text>
                  <Text style={styles.promptHeadline}>{opt.text}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
          <View style={styles.dots}>
            {options.map((opt, i) => (
              <View
                key={opt.id ?? 'fallback'}
                style={[styles.dot, { backgroundColor: i === index ? colors.accent : colors.hairline }]}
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
