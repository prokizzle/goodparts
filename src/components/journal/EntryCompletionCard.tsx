import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';
import { Motion } from '../../design-tokens/motion';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface } from '../primitives';
import type { CompletionSummary } from './entryCompletion/entryChangeSummary';
import { ENTRANCE_RISE, makeStyles } from './EntryCompletionCard.styles';

export interface EntryCompletionCardProps {
  summary: CompletionSummary;
  /** Opens the entry. The screen dismisses the card as it goes. */
  onOpen: () => void;
  onDismiss: () => void;
  /** useReduceMotionLive(): the entrance runs only when this is false. */
  reduceMotion: boolean | null;
}

/**
 * "What this entry found", at the top of Home (GOO-911, decision 033). One button that opens the
 * entry, with the dismiss control beside it. Lines that arrive later appear in place, without
 * motion and without taking focus.
 */
export function EntryCompletionCard({ summary, onOpen, onDismiss, reduceMotion }: EntryCompletionCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const animate = reduceMotion === false;
  const entrance = useRef(new Animated.Value(animate ? 0 : 1)).current;

  useEffect(() => {
    if (!animate) {
      // Reduce Motion turned on mid-entrance: show the card as it ends, at once.
      entrance.setValue(1);
      return undefined;
    }
    const run = Animated.timing(entrance, {
      toValue: 1,
      duration: Motion.gentle,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
    // Once per card: the screen keys the card by entry, so a new completion mounts a new one.
  }, [animate, entrance]);

  const rise = entrance.interpolate({ inputRange: [0, 1], outputRange: [ENTRANCE_RISE, 0] });
  return (
    <Animated.View style={{ opacity: entrance, transform: [{ translateY: rise }] }}>
      <PressableSurface style={styles.card}>
        <Pressable
          onPress={onOpen}
          accessibilityRole="button"
          accessibilityLabel={summary.accessibilityLabel}
          accessibilityHint="Opens the entry"
          style={({ pressed }) => [styles.body, pressed && styles.bodyPressed]}
        >
          <View style={styles.eyebrowRow}>
            <GoodPartsIcon name="sparkles" size={13} color={colors.accentText} />
            <Text style={styles.eyebrow}>What this entry found</Text>
          </View>
          <Text style={styles.title}>{summary.title}</Text>
          {/* Keyed by text: every line is distinct (merge lines are deduped in phase2ItemsFor). */}
          {summary.lines.map((line) => (
            <Text key={line} style={styles.line}>{line}</Text>
          ))}
          {summary.pendingLine !== null && <Text style={styles.pending}>{summary.pendingLine}</Text>}
        </Pressable>
        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Dismiss entry summary"
          style={({ pressed }) => [styles.dismiss, pressed && styles.dismissPressed]}
        >
          <GoodPartsIcon name="close" size={17} color={colors.textSecondary} />
        </Pressable>
      </PressableSurface>
    </Animated.View>
  );
}
