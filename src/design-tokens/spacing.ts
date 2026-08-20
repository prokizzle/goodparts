import { Platform } from 'react-native';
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
  // GOO-446: the ramp now covers what the app actually draws — 14 and 16 were
  // the two most-used radii in the codebase while Radius was referenced six
  // times. Geometry-derived circles (size / 2) and micro-radii on 2-3pt
  // progress tracks stay inline: they are measurements, not design choices.
  xs: 4,
  sm: 8,
  md: 12,
  lg: 14, // contemplative cards (matches the kit's --radius-lg)
  xl: 16,
  xxl: 22,
  pill: 999,
  full: 9999,
} as const;

// Minimum tappable target in points (--hit-target).
// iOS HIG says 44 pt; Material and the Play pre-launch accessibility scanner
// expect 48 dp (GOO-502) — controls at 44 get flagged as small targets there.
export function minHitTarget(os: string): number {
  return os === 'android' ? 48 : 44;
}

export const HitTarget = minHitTarget(Platform.OS);

/** GOO-439: hitSlop insets that extend a touchable whose VISUAL is (width x height)
 *  to at least HitTarget on both axes. Use this instead of hand-rolled hitSlop so
 *  the arithmetic (and the 44 floor) lives in one place: a control that shrinks
 *  later keeps its full-size reach only if the numbers passed here shrink with it,
 *  which the co-located style makes obvious in review. Odd deficits round UP —
 *  landing at 45 is fine, landing at 43 defeats the point. RN hit rects are view
 *  bounds + hitSlop only; margins are NOT tappable (the transcript-toggle bug this
 *  ticket found had priced a margin into the target). */
export function hitSlopToReach(
  width: number,
  height: number,
): { top: number; bottom: number; left: number; right: number } {
  const perSide = (visual: number): number => Math.max(0, Math.ceil((HitTarget - visual) / 2));
  const vertical = perSide(height);
  const horizontal = perSide(width);
  return { top: vertical, bottom: vertical, left: horizontal, right: horizontal };
}

// React Native shadow presets (iOS shadow* + Android elevation). The CSS kit
// layers two box-shadows per token; RN renders a single layer, so each preset
// approximates the dominant layer of its --shadow-* token.
//
// GOO-436, measured: `card`, `cardWarm`, `cardSubtle`, and `toast` are
// LIGHT-ONLY. Each casts a dark shadow (#000 or forest-ink #2e3b2a) at 4-12%
// opacity; over the dark canvas (#1a1e18, CIE L* 10.66) the card presets peak
// at 0.5-1.0 L* pre-blur and `toast` (12%) at 1.9 L* pre-blur, all diffused
// well below JND by their blur radii — nothing renders. (`cardWarm`'s ink is
// LIGHTER than the canvas, so it faintly lightens; sub-JND either way.)
// `hero` (40% black, 5.5 L* peak) is the only preset
// that visibly reads in dark. In dark mode, elevation is carried by the
// surface ramp fill + the hairline border instead (see colors.ts). Values are
// deliberately unchanged here — documenting, not redesigning.
export const Shadow = {
  // Light-only (see GOO-436 note above): invisible on the dark canvas.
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
  // Light-only: #2e3b2a at 5% opacity renders nothing on the dark canvas
  // (GOO-436) — in dark, SurfaceCard's separation comes from its fill + border.
  cardWarm: {
    shadowColor: '#2e3b2a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  // Light-only (GOO-436): 4% black is invisible over the dark canvas.
  cardSubtle: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 1,
    elevation: 1,
  },
  // Light-only (GOO-436): 12% black still reads as flat on the dark canvas.
  toast: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
  // The one preset that visibly renders in BOTH themes: 40% black survives
  // compositing over the dark canvas (GOO-436).
  hero: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 4,
  },
} as const;
