import { ACCESSIBILITY_FONT_SCALE } from '../../settings/settingsRowLayout';
import {
  LONGEST_TITLE_WORD_WIDTH,
  permCardLayout,
  rowTextColumnWidth,
  stacksPermCard,
  UNAVAILABLE_MAX_WIDTH,
} from '../permCardLayout';
import { permissionItems } from '../onboardingStepCopy';

// iOS Dynamic Type scales the 17pt body: Large 17, xLarge 19, xxLarge 21, xxxLarge 23, AX1 28.
const LARGE = 1;
const X_LARGE = 19 / 17;
const XX_LARGE = 21 / 17;
const XXX_LARGE = 23 / 17;
const AX1 = 28 / 17;
const AX3 = 40 / 17;

const IPHONE_SE = 375;
const IPHONE_17 = 402;
const IPHONE_PRO_MAX = 440;

describe('stacksPermCard (goodparts-5kdf)', () => {
  it('keeps the row at the standard sizes that leave room for the title', () => {
    for (const width of [IPHONE_SE, IPHONE_17, IPHONE_PRO_MAX]) {
      expect(stacksPermCard(LARGE, width)).toBe(false);
      expect(stacksPermCard(X_LARGE, width)).toBe(false);
    }
    expect(stacksPermCard(XX_LARGE, IPHONE_17)).toBe(false);
    expect(stacksPermCard(XXX_LARGE, IPHONE_PRO_MAX)).toBe(false);
  });

  it('stacks on a narrow phone at a large non-AX size, where "Notifications" broke mid-word', () => {
    expect(stacksPermCard(XXX_LARGE, IPHONE_SE)).toBe(true);
    expect(stacksPermCard(XX_LARGE, IPHONE_SE)).toBe(true);
  });

  it('stacks at every accessibility size, whatever the width', () => {
    for (const scale of [ACCESSIBILITY_FONT_SCALE, AX1, AX3]) {
      expect(stacksPermCard(scale, IPHONE_PRO_MAX)).toBe(true);
      expect(stacksPermCard(scale, Number.NaN)).toBe(true);
    }
  });

  it('keeps the row when the scale or the width is unknown', () => {
    expect(stacksPermCard(Number.NaN, IPHONE_SE)).toBe(false);
    expect(stacksPermCard(XXX_LARGE, Number.NaN)).toBe(false);
    expect(stacksPermCard(X_LARGE, IPHONE_SE, Number.NaN)).toBe(false);
  });

  // Copilot on #1388: the in-app Display text size scales the headline title on top of the OS
  // scale. On an SE at xLarge, Display Large (1.15) needs ~139pt for "Notifications" in a
  // ~134pt column. The fixed 11pt pill label stays on the OS scale alone.
  it('counts the in-app text size in the title width', () => {
    expect(stacksPermCard(X_LARGE, IPHONE_SE)).toBe(false);
    expect(stacksPermCard(X_LARGE, IPHONE_SE, 1.15)).toBe(true);
    expect(stacksPermCard(LARGE, IPHONE_17, 1.15)).toBe(false);
    expect(stacksPermCard(XX_LARGE, IPHONE_17, 0.9)).toBe(false);
    expect(permCardLayout(X_LARGE, IPHONE_SE, 1.15).stacked).toBe(true);
  });

  it('measures the text column beside the icon and the pill', () => {
    // 402 − 64 screen padding − 32 card padding − 1 border − 40 icon − 24 gaps − 24 pill padding − 50.
    expect(rowTextColumnWidth(IPHONE_17, LARGE)).toBe(167);
    expect(rowTextColumnWidth(IPHONE_17, 2)).toBe(117);
  });
});

describe('LONGEST_TITLE_WORD_WIDTH', () => {
  it('is measured for "Notifications", still the longest word in any card title', () => {
    const words = ['ios', 'android'].flatMap((os) => permissionItems(os).flatMap((p) => p.title.split(' ')));
    const longest = words.reduce((a, b) => (b.length > a.length ? b : a), '');
    expect(longest).toBe('Notifications');
    expect(LONGEST_TITLE_WORD_WIDTH).toBeGreaterThanOrEqual(108);
  });
});

describe('permCardLayout (goodparts-5kdf)', () => {
  it('lays out a row when the title fits beside the pill', () => {
    const layout = permCardLayout(LARGE, IPHONE_17);
    expect(layout.stacked).toBe(false);
    expect(layout.card).toMatchObject({ flexDirection: 'row', alignItems: 'center' });
    // The icon and text take the room the control leaves, as the old `text: { flex: 1 }` did.
    expect(layout.head).toMatchObject({ flexDirection: 'row', flex: 1 });
    expect(layout.unavailableText).toEqual({ flexShrink: 1, textAlign: 'right', maxWidth: UNAVAILABLE_MAX_WIDTH });
  });

  it('stacks the icon, the text and the control, left-aligned, when it does not', () => {
    for (const [scale, width] of [
      [AX3, IPHONE_17],
      [XXX_LARGE, IPHONE_SE],
    ]) {
      const layout = permCardLayout(scale, width);
      expect(layout.stacked).toBe(true);
      expect(layout.card).toMatchObject({ flexDirection: 'column', alignItems: 'flex-start' });
      // The icon sits above the text, so the title gets the card's full width.
      expect(layout.head).toMatchObject({ flexDirection: 'column', alignSelf: 'stretch' });
      expect(layout.head).not.toHaveProperty('flex');
      // Left-aligned under the text, with no width cap to break the note mid-word.
      expect(layout.unavailableText).toEqual({ textAlign: 'left' });
    }
  });

  // Reopened: at a large non-AX size the Required badge still ran under the pill. The title row
  // wraps at every size, so the badge drops a line only when it does not fit.
  it('lets the title shrink and the Required badge wrap to its own line at every size', () => {
    for (const scale of [LARGE, XXX_LARGE, AX3, Number.NaN]) {
      const layout = permCardLayout(scale, IPHONE_17);
      expect(layout.titleRow).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
      expect(layout.title).toEqual({ flexShrink: 1 });
    }
  });
});
