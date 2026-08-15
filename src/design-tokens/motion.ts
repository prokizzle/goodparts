/** GOO-446: motion tokens. The audit found zero — 11 inline durations across
 *  three animation systems described a design system with no opinion about
 *  time. These are the durations the app had already converged on, named:
 *  every animated `duration:` outside this file must reference one (the
 *  motionTokens test enforces it).
 *
 *  Easing curves stay per-system (RN Animated and Reanimated ship different
 *  Easing objects with the same shapes) — the named duration is the shared
 *  vocabulary; the curve is an implementation detail of the system running it. */
export const Motion = {
  /** Micro-feedback: fades, small reveals. */
  fast: 160,
  /** Standard transitions: drawer, sheet, layout shifts. */
  gentle: 220,
  /** One full revolution of the processing spinner. */
  spin: 900,
  /** Working-indicator pulse half-cycle. */
  pulse: 1000,
  /** Slow ambient drift (constellation orbits). */
  drift: 1400,
  /** Breathing pulse half-cycle — the app's resting heartbeat. */
  breathe: 1500,
} as const;
