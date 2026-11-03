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
  /** The one beat every processing loop keeps (goodparts-jss, MOT-10): the ring's revolution,
   *  the working pulse's and the stage halo's half-cycle, the pending shimmer's sweep. Four loops
   *  on four tempos (900, 1000, 1400, 1500) read as four unrelated alarms; one beat reads as the
   *  app breathing while it works. */
  breathe: 1500,
} as const;
