import { useEffect, useRef, useState } from "react";
import {
  Dimensions,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { HitTarget, Shadow, Spacing, hitSlopToReach } from "../../../design-tokens/spacing";
import { ActiveOpacity } from "../../../design-tokens/interaction";
import { useReduceMotionLive } from "../../../hooks/useReduceMotionLive";
import { FontFamilies } from "../../../design-tokens/typography";
import { useTheme } from "../../../theme/ThemeContext";
import { ContentMenu } from "../../ContentMenu";
import { GoodPartsIcon } from "../../GoodPartsIcon";
import { confirmDestructive } from "../../primitives";
import { isSpecificPrompt, type PromptOption } from "../promptGenerator";
import {
  CHEVRON_GUTTER,
  canDismissPrompt,
  chevronVisibility,
  nextPromptIndex,
  pagerMetrics,
  promptOptionKey,
  PROMPT_ROTATE_MS,
  shouldAutoRotate,
  stepPromptIndex,
} from "./promptPagerState";

interface RecordHeroIdleProps {
  recordDisabled?: boolean;
  /** Swipeable prompt options; options[index] is recorded on the mic tap (GOO-316). */
  options: PromptOption[];
  index: number;
  onIndexChange: (index: number) => void;
  /** Record the selected prompt (attaches its id when a server prompt). */
  onPress: () => void;
  /** Record a free, prompt-less entry ("or just speak freely"). */
  onRecordFree: () => void;
  /**
   * Retire a server prompt the user does not want asked again (GOO-392).
   *
   * Optional: when absent the menu is not rendered at all, which is also what happens for
   * a locally-generated fallback prompt with no server row.
   */
  onDismissPrompt?: (promptId: string) => void;
}

const eyebrowFor = (opt: PromptOption | undefined) =>
  isSpecificPrompt(opt) ? "A GENTLE PROMPT" : "WHAT'S HERE RIGHT NOW?";

export function RecordHeroIdle({
  recordDisabled = false,
  options,
  index,
  onIndexChange,
  onPress,
  onRecordFree,
  onDismissPrompt,
}: RecordHeroIdleProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const scrollRef = useRef<ScrollView>(null);
  // Seed with the window width so the first paint renders full-width pages instead
  // of zero-width (invisible) ones; onLayout corrects it to the card's exact width
  // a frame later. Avoids a flash of blank pager on mount.
  const [width, setWidth] = useState(() => Dimensions.get("window").width);
  const selected = options[index] ?? options[0];
  const isSpecific = isSpecificPrompt(selected);
  const canSwipe = options.length > 1;
  const { pageWidth, gutter } = pagerMetrics(width);
  const chevrons = chevronVisibility(index, options.length);

  // Built once and placed by each branch. Absent for a locally-generated fallback prompt,
  // which has no server row to retire — the reason this is a menu and not a gesture: an
  // absent button reads as nothing, a gesture that no-ops reads as broken (GOO-392).
  // Latched, never cleared: see shouldAutoRotate. Once the user has chosen a prompt the
  // card must hold still, because the mic records whichever one is showing.
  const [hasInteracted, setHasInteracted] = useState(false);

  const promptMenu = canDismissPrompt(selected, !!onDismissPrompt) ? (
    <ContentMenu
      fields={[]}
      contentLabel="prompt"
      // Opening the menu is the user taking over, exactly as a swipe or a chevron tap is —
      // the same latch, for the same reason. Without it the carousel keeps auto-rotating
      // under the open sheet, and "Stop asking this" would suppress whichever prompt
      // rotated in rather than the one they opened it on.
      onOpen={() => setHasInteracted(true)}
      actions={[
        {
          id: "dismiss",
          // Named for the intent, not the mechanic. The open prompt set is deleted and
          // regenerated after every entry, so hiding this card is not what the action
          // buys — stopping the generator reproducing the question is.
          label: "Stop asking this",
          // Optional call: canDismissPrompt already proved the handler is wired, but the
          // narrowing does not survive the helper, and asserting would outlive the check.
          //
          // Retiring a prompt cannot be undone from the app, so it confirms first.
          onPress: () =>
            confirmDestructive({
              title: "Stop asking this?",
              message: "This question won't be suggested again.",
              confirmLabel: "Stop asking",
              onConfirm: () => onDismissPrompt?.(selected.id as string),
            }),
        },
      ]}
    />
  ) : null;
  // Live, not Reanimated's start-up snapshot. Unknown (null) counts as reduced, so a
  // Reduce Motion user never sees a first rotation before the async check resolves.
  const reduceMotion = useReduceMotionLive();
  const autoRotate = shouldAutoRotate({
    count: options.length,
    hasInteracted,
    reduceMotion: reduceMotion !== false,
  });

  // Keep the pager aligned to the selected index when it changes externally (e.g.
  // the pool shrank after a prompt retired, GOO-318) or after the width is known.
  useEffect(() => {
    if (pageWidth > 0)
      scrollRef.current?.scrollTo({ x: index * pageWidth, animated: false });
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
          <View
            style={styles.pager}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          >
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
                  key={promptOptionKey(opt, i)}
                  style={[
                    styles.page,
                    { width: pageWidth, paddingHorizontal: gutter },
                  ]}
                  // Off-screen pages are, to a screen reader, more prompts with no way to
                  // tell which one the mic will record. Only the selected page is exposed;
                  // the chevrons below are how VoiceOver moves between them.
                  accessibilityElementsHidden={i !== index}
                  importantForAccessibility={
                    i === index ? "yes" : "no-hide-descendants"
                  }
                >
                  <Text
                    style={[
                      type.sectionEyebrow,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {eyebrowFor(opt)}
                  </Text>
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
                activeOpacity={ActiveOpacity}
                accessibilityLabel="Previous prompt"
                accessibilityRole="button"
              >
                <GoodPartsIcon
                  name="chevronLeft"
                  size={22}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            )}
            {chevrons.right && (
              <TouchableOpacity
                onPress={() => step(1)}
                style={[styles.chevron, styles.chevronRight]}
                activeOpacity={ActiveOpacity}
                accessibilityLabel="Next prompt"
                accessibilityRole="button"
              >
                <GoodPartsIcon
                  name="chevronRight"
                  size={22}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            )}
          </View>
          {/* The active dot is an elongated pill rather than a larger circle. Equal dots
              read as a row of decoration — the report's "they also look like they could
              be a design separator" — while one stretched marker among circles is the
              shape people already know as pagination. */}
          {/* The active dot takes textSecondary, not accent: the mic orb is this
              card's one accent. Colour is still not the sole indicator — the active
              marker is the elongated pill, per the comment above. */}
          <View style={styles.dots}>
            {options.map((opt, i) => (
              <View
                key={promptOptionKey(opt, i)}
                style={[
                  styles.dot,
                  i === index && styles.dotActive,
                  {
                    backgroundColor:
                      i === index ? colors.textSecondary : colors.hairline,
                  },
                ]}
              />
            ))}
            {/* Rides the dots row rather than the prompt itself, and absolutely so the
                dots stay optically centred and the row gains no height. The prompt band
                above is off limits: the chevrons are 44pt targets centred on a gutter
                narrower than that, so they reach INWARD past it, and any control at the
                trailing edge of a page would sit underneath one. */}
            {promptMenu && <View style={styles.promptMenu}>{promptMenu}</View>}
          </View>
        </>
      ) : (
        <>
          {/* One prompt means no pager and no chevrons, so the eyebrow row is free — the
              menu trails it here instead of riding the dots that do not exist. */}
          <View style={styles.soloEyebrowRow}>
            <Text
              style={[
                type.sectionEyebrow,
                { color: colors.textSecondary },
              ]}
            >
              {eyebrowFor(selected)}
            </Text>
            {promptMenu}
          </View>
          <Text style={styles.promptHeadline}>{selected?.text ?? ""}</Text>
        </>
      )}
      <TouchableOpacity
        onPress={onPress}
        disabled={recordDisabled}
        accessibilityState={{ disabled: recordDisabled }}
        style={[styles.recordOrb, recordDisabled && { backgroundColor: colors.textMuted }]}
        activeOpacity={ActiveOpacity}
        accessibilityLabel={
          isSpecific
            ? "Record a response to this prompt"
            : "Start recording"
        }
        accessibilityRole="button"
      >
        {/* GOO-437: the orb fill (accentDeep) is light in dark mode — white sat
            at 2.67:1; textOnPrimary is the palette's on-fill ink (6.32:1). */}
        <GoodPartsIcon name="micFill" size={26} color={colors.textOnPrimary} />
      </TouchableOpacity>
      {isSpecific && (
        <TouchableOpacity
          onPress={onRecordFree}
          disabled={recordDisabled}
          accessibilityState={{ disabled: recordDisabled }}
          activeOpacity={ActiveOpacity}
          hitSlop={FREE_LINK_SLOP}
          style={styles.freeLink}
          accessibilityLabel="Record a free entry instead"
          accessibilityRole="button"
        >
          <Text style={styles.freeLinkText}>or just speak freely</Text>
          <GoodPartsIcon
            name="chevronRight"
            size={15}
            color={colors.textSecondary}
          />
        </TouchableOpacity>
      )}
    </View>
  );
}

// GOO-439: link width is content-driven and credibly >= HitTarget; the top slop
// stays inside the Spacing.lg margin below the orb, so the two targets don't overlap.
const FREE_LINK_SLOP = hitSlopToReach(HitTarget, 28);

const makeStyles = (
  colors: ReturnType<typeof useTheme>["colors"],
  type: ReturnType<typeof useTheme>["type"],
) =>
  StyleSheet.create({
    recordContent: {
      alignItems: "center",
    },
    pager: {
      alignSelf: "stretch",
    },
    page: {
      alignItems: "center",
    },
    // Absolute inside the dots row so the dots stay centred and the row keeps its height.
    promptMenu: {
      position: "absolute",
      right: 0,
      // Centres the 44pt trigger on the dots row without stretching it.
      top: "50%",
      transform: [{ translateY: -HitTarget / 2 }],
    },
    // The one-prompt branch lays the menu out in flow instead — there is no dots row to
    // ride, and no chevrons to collide with.
    soloEyebrowRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      alignSelf: "stretch",
    },
    chevron: {
      position: "absolute",
      // Pinned to the eyebrow-plus-headline band rather than centred on the pager, so the
      // chevrons sit level with the prompt they move between.
      top: 0,
      bottom: 0,
      width: HitTarget,
      alignItems: "center",
      justifyContent: "center",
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
      fontFamily: type.title2.fontFamily,
      fontSize: 19,
      lineHeight: 25,
      color: colors.textPrimary,
      textAlign: "center",
      marginTop: Spacing.sm,
      marginBottom: Spacing.lg,
    },
    dots: {
      flexDirection: "row",
      gap: Spacing.sm,
      marginBottom: Spacing.lg,
      // Stretch + centre, so the row spans the card and the dots stay optically centred
      // within it. Without the stretch the row sizes to the dots' intrinsic width and the
      // absolutely-positioned menu anchors to THAT — landing on top of the dots near the
      // middle instead of at the card's trailing edge.
      alignSelf: "stretch",
      justifyContent: "center",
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
      alignItems: "center",
      justifyContent: "center",
      // A neutral token shadow, not an accent-tinted glow.
      ...Shadow.card,
    },
    freeLink: {
      minHeight: 28,
      marginTop: Spacing.lg,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: Spacing.xs,
    },
    freeLinkText: {
      // GOO-502: a bare fontWeight falls back to the system font; pair it with
      // the loaded bold face (iOS still reads the weight).
      fontFamily: FontFamilies.sansBold,
      fontSize: 13.5,
      fontWeight: "600",
      color: colors.textSecondary,
    },
  });
