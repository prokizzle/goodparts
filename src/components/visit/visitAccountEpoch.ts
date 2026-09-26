/**
 * Which account a Visit-style screen (the part Visit, the self-finding practice) was started for,
 * and how many times it has had to start again.
 *
 * The screen is keyed on `restarts`, so every account transition remounts it and nothing of the
 * previous account's (the draft, the sent payload, the client key) outlives it. The one
 * exception is the store hydrating: until any account has been seen, a first uid arriving after
 * none is the same person's session loading, not a switch.
 *
 * `settled` is what makes that exception one-shot. Keying the exception on "the previous uid was
 * null" alone also let a sign-out through: after u1 → null, the following null → u2 looked like
 * hydration, so the screen kept the anonymous draft across accounts.
 */
export interface VisitAccountEpoch {
  readonly uid: string | null;
  readonly restarts: number;
  /** An account has been seen, so every later uid change is a switch. */
  readonly settled: boolean;
}

export function initialVisitAccountEpoch(uid: string | null): VisitAccountEpoch {
  return { uid, restarts: 0, settled: uid !== null };
}

/** The same object when nothing changed, so a render-phase caller can compare by identity. */
export function nextVisitAccountEpoch(epoch: VisitAccountEpoch, uid: string | null): VisitAccountEpoch {
  if (uid === epoch.uid) return epoch;
  if (!epoch.settled) return { uid, restarts: epoch.restarts, settled: uid !== null };
  return { uid, restarts: epoch.restarts + 1, settled: true };
}
