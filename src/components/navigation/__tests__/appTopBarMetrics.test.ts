import {
  APP_TOP_BAR_HEIGHT,
  appTopBarContentOffset,
  shouldRenderAppTopBar,
} from '../appTopBarMetrics';

describe('appTopBarMetrics', () => {
  // Pinned to a literal on purpose. Five screens pad their content by this number
  // and nothing else in the codebase asserts it, so changing it should mean editing
  // a failing test on purpose rather than silently shifting every screen's layout.
  it('pins the bar height that every tab screen pads by', () => {
    expect(APP_TOP_BAR_HEIGHT).toBe(54);
  });

  it('adds the safe-area top inset to the bar height', () => {
    expect(appTopBarContentOffset(59)).toBe(113);
  });

  it('handles a zero inset (Android without a notch)', () => {
    expect(appTopBarContentOffset(0)).toBe(54);
  });

  // The behavioural half of the contract, which survives a deliberate change to the
  // constant: whatever the bar height is, the offset clears the inset by exactly it.
  it('clears any inset by exactly the bar height', () => {
    for (const inset of [0, 20, 47, 59]) {
      expect(appTopBarContentOffset(inset) - inset).toBe(APP_TOP_BAR_HEIGHT);
    }
  });

  // GOO-368. The bar is position:absolute, so anything it grows by is drawn straight
  // over the screen underneath. While this ignored the peek, the transcribing strip
  // covered the first rows of the content it was reporting on.
  it('clears the peek region as well as the bar', () => {
    expect(appTopBarContentOffset(59, 34)).toBe(113 + 34);
  });

  it('is unchanged when no peek is showing', () => {
    // The default has to reproduce the old value exactly, or every screen shifts.
    expect(appTopBarContentOffset(59)).toBe(appTopBarContentOffset(59, 0));
  });

  it('grows with the peek, since a failed take is taller than a progress strip', () => {
    // Three real heights: absent, one-line strip, two lines plus Retry/Discard.
    const none = appTopBarContentOffset(59, 0);
    const strip = appTopBarContentOffset(59, 34);
    const failed = appTopBarContentOffset(59, 78);
    expect(strip).toBeGreaterThan(none);
    expect(failed).toBeGreaterThan(strip);
  });

  it('floors a nonsense measurement instead of propagating it into a padding', () => {
    // onLayout is the source, and a NaN reaching a ScrollView's paddingTop would
    // collapse the offset to nothing — the same overlap arriving by another route.
    expect(appTopBarContentOffset(59, Number.NaN)).toBe(113);
    expect(appTopBarContentOffset(59, -20)).toBe(113);
    expect(appTopBarContentOffset(Number.NaN, 10)).toBe(APP_TOP_BAR_HEIGHT + 10);
    expect(appTopBarContentOffset(Number.POSITIVE_INFINITY)).toBe(APP_TOP_BAR_HEIGHT);
  });
});

describe('shouldRenderAppTopBar', () => {
  it('renders the bar on the four visible tabs', () => {
    expect(shouldRenderAppTopBar('/journal')).toBe(true);
    expect(shouldRenderAppTopBar('/insights')).toBe(true);
    expect(shouldRenderAppTopBar('/parts')).toBe(true);
    expect(shouldRenderAppTopBar('/mentions')).toBe(true);
  });

  it('stands down on settings, which owns its own header and back chevron', () => {
    expect(shouldRenderAppTopBar('/settings')).toBe(false);
  });

  it('still renders for nested settings paths, which sit outside the tab group', () => {
    expect(shouldRenderAppTopBar('/settings/theme')).toBe(true);
  });
});
