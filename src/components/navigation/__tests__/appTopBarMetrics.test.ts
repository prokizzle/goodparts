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
