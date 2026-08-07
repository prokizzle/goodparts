import { HStack, Text, VStack } from '@expo/ui/swift-ui';
import {
  background,
  font,
  foregroundStyle,
  frame,
  padding,
  shapes,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

/**
 * The content state pushed into the activity. Mirrors LiveActivityContent minus the
 * fields ActivityKit owns (staleAt is applied at the call site, isTerminal decides
 * whether we update or end).
 *
 * Every string that reaches this type is already neutral by construction. Do NOT add
 * a stage name, entry title or transcript field here: a Lock Screen is readable by
 * anyone near the phone, and this app's whole posture is that what it infers about a
 * user stays private to them.
 */
type EntryProgressProps = {
  label: string;
  /**
   * Kept in the contract though the banner no longer draws it (GOO-349): the Dynamic
   * Island's minimal slot still shows it, `liveActivityContent` still computes it, and
   * the worker's end push still sends it. Removing it from the type would break the
   * ContentState the server encodes.
   */
  progress: number;
};

/**
 * Brand palette, hardcoded, mirroring `design-tokens/colors.ts`.
 *
 * This component runs inside the widget extension process — a separate target with no
 * React tree, which cannot import ThemeContext, `useTheme`, or `design-tokens`.
 * `environment.colorScheme` is the only theme signal available, so light/dark is branched
 * on manually. That constraint is why these are literals, and it is also why they drift:
 * before GOO-349 this file used neutral greys with no relation to the palette, which is a
 * large part of why the card did not read as this app's.
 *
 * `onBrand` flips to a dark value in dark mode because `primary` there is a light sage —
 * white lettering on it would be illegible. That mirrors `textOnPrimary` in the tokens.
 */
const LIGHT = {
  brand: '#3f5038',
  onBrand: '#ffffff',
  headline: '#2e3b2a',
  muted: '#5e6b58',
} as const;

const DARK = {
  brand: '#a8b5a0',
  onBrand: '#1a1e18',
  headline: '#e8e4de',
  muted: '#9da89a',
} as const;

/**
 * Minimum height for the banner.
 *
 * The first attempt at this ticket set 76, which a screenshot from a real Lock Screen
 * showed was already the natural height — a minimum only grows a view, so it changed
 * nothing. This is sized to the redesigned content instead: 16pt padding, a 26pt brand
 * row, 12pt of separation and the headline, and then enough slack that the card reads as
 * a card rather than as three stacked rows.
 */
const BANNER_MIN_HEIGHT = 96;

/**
 * Fill the row rather than hugging the content.
 *
 * This became load-bearing when the progress bar was removed. `ProgressView` is greedy
 * horizontally, so it had been stretching the VStack to full width as a side effect; with
 * only text left, the stack hugs and the card would sit narrow in the middle of the
 * presentation.
 *
 * A large finite width rather than SwiftUI's `.frame(maxWidth: .infinity)`: `FrameModifier`
 * maps onto `.frame(maxWidth:)` but types the parameter `number`, and whether a JS
 * `Infinity` survives the Expo Modules Record bridge as `CGFloat.infinity` is not
 * something the source settles. A bad numeric conversion here fails on the Lock Screen,
 * which is the worst place to crash and the hardest to debug. SwiftUI clamps this to the
 * width the presentation offers, which is far below it.
 */
const BANNER_MAX_WIDTH = 10_000;

/** The app's mark: a lowercase g on a rounded square, mirroring `LogoMark`. */
const BRAND_MARK_SIZE = 26;

const EntryProgress = (props: EntryProgressProps, environment: LiveActivityEnvironment) => {
  'widget';
  const percent = `${Math.round(props.progress * 100)}%`;
  const c = environment.colorScheme === 'dark' ? DARK : LIGHT;

  return {
    /**
     * A card that says whose it is and what is happening, and nothing else (GOO-349).
     *
     * No progress bar. The bar was a stock-tinted iOS control that read as someone else's
     * app, and the fraction it drew is not information the user can act on — the pipeline
     * finishes when it finishes, and the number moving does not change what they would do.
     * Saying it is being worked on, in this app's voice, is the whole job.
     */
    banner: (
      <VStack
        alignment="leading"
        spacing={12}
        modifiers={[
          padding({ all: 16 }),
          // Pad first, then frame, so the minimum is the height of the padded card rather
          // than of its contents inside the padding.
          frame({
            minHeight: BANNER_MIN_HEIGHT,
            maxWidth: BANNER_MAX_WIDTH,
            alignment: 'leading',
          }),
        ]}
      >
        <HStack spacing={9} alignment="center">
          <Text
            modifiers={[
              font({ size: 15, weight: 'bold' }),
              foregroundStyle(c.onBrand),
              frame({ width: BRAND_MARK_SIZE, height: BRAND_MARK_SIZE, alignment: 'center' }),
              // `background(color, shape)` is the purpose-built modifier and clips the fill
              // itself, so it replaces a separate cornerRadius. Ordered after frame so it
              // fills the square rather than hugging the letter.
              //
              // `continuous` is the iOS squircle rather than a circular arc — the curve a
              // real app icon uses, and what `LogoMark` approximates in React Native with
              // borderRadius ≈ 0.28 × size.
              background(
                c.brand,
                shapes.roundedRectangle({ cornerRadius: 8, roundedCornerStyle: 'continuous' }),
              ),
            ]}
          >
            g
          </Text>
          <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(c.muted)]}>
            GoodParts
          </Text>
        </HStack>
        <Text modifiers={[font({ size: 18, weight: 'semibold' }), foregroundStyle(c.headline)]}>
          {props.label}
        </Text>
      </VStack>
    ),
    // The Dynamic Island's minimal slot, which iOS already badges with the app icon — so
    // identity is covered there and the few characters available are better spent on the
    // one thing the banner no longer says.
    minimal: <Text modifiers={[foregroundStyle(c.muted)]}>{percent}</Text>,
  };
};

export default createLiveActivity('EntryProgress', EntryProgress);
