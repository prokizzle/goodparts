import { statusBarStyleFor } from '../statusBarStyle';

// GOO-487: nothing rendered a StatusBar, so under edge-to-edge the icon tint followed the
// system uiMode rather than the in-app theme. A user who picks dark in-app on a light
// system got dark icons on the #1a1e18 background (and vice versa). The style is the
// INVERSE of the resolved scheme — light icons on a dark background.
describe('statusBarStyleFor', () => {
  it('puts light icons on the dark palette', () => {
    expect(statusBarStyleFor('dark')).toBe('light');
  });

  it('puts dark icons on the light palette', () => {
    expect(statusBarStyleFor('light')).toBe('dark');
  });
});
