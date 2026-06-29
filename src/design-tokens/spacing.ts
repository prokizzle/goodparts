// Foundation spacing / radii / shadow tokens, mirroring the Feeling Mindful
// design system (ds-tokens.css: --space-*, --radius-*, --shadow-*, --hit-target).
// Components still inline these values today; migrate to the tokens incrementally
// so the scale lives in one place.

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  cardPadding: 16,
  screenHorizontal: 20,
  section: 24,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 14, // contemplative cards (matches the kit's --radius-lg)
  pill: 999,
  full: 9999,
} as const;

// Minimum tappable target in points (--hit-target).
export const HitTarget = 44;

// React Native shadow presets (iOS shadow* + Android elevation). The CSS kit
// layers two box-shadows per token; RN renders a single layer, so each preset
// approximates the dominant layer of its --shadow-* token.
export const Shadow = {
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  // GoodParts surface cards — a warm forest-ink shadow (softer + larger blur
  // than the generic card token). The shared value for SurfaceCard /
  // PressableSurface so the two can't drift apart.
  cardWarm: {
    shadowColor: '#2e3b2a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  cardSubtle: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 1,
    elevation: 1,
  },
  toast: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
  hero: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 4,
  },
} as const;
