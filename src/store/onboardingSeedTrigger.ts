// When it is safe to fire the onboarding prompt seed from outside bootstrap.
//
// Bootstrap seeds only after a SUCCESSFUL load (journalStore's `if (!get().error)`), because
// loadAll swallows its errors — it sets `error` and leaves `entries` empty, so seeding off a
// failed load reads an empty entries array and would seed a returning user.
//
// finishOnboarding needs the same guarantee but cannot simply skip: bootstrap ran seconds
// earlier, before the answers existed, and never re-runs (GOO-530). So instead of dropping the
// trigger when no load has landed yet, wait for one and seed then.
//
// Two conditions, and both are load-bearing:
//
//   - `loadsApplied > 0`. NOT `!isLoading`: every in-scope settle clears the spinner, including
//     a load that a newer one has already overtaken and that therefore writes no data
//     (loadSequence.ts). `loadsApplied` advances only where a load actually writes data, and
//     journalStore resets it with the rest of the account-scoped state, so a count from the
//     PREVIOUS account cannot speak for this one (GOO-556).
//   - `error === null`. A load may apply its data while a newer load's failure still stands
//     (`apply-keep-error` in loadSequence.ts). That is the same failed-load condition bootstrap
//     refuses to seed under, so the counter alone is not enough to call the store healthy.
//
// Pure wiring over injected deps, so the rule is unit-tested even though both call sites
// (journalStore, useOnboardingFlow) are excluded from coverage.

export interface SeedTriggerState {
  /** Count of loads that have applied data under the CURRENT account — see journalStore. */
  loadsApplied: number;
  /** A load's error, which an applied older snapshot does not clear. */
  error: string | null;
}

export interface SeedTriggerDeps<S extends SeedTriggerState> {
  getState: () => S;
  /** Zustand's subscribe: returns its own unsubscribe. */
  subscribe: (listener: (state: S) => void) => () => void;
  seed: () => Promise<void>;
}

/** True once a load has put real data in the store and no load error is standing. */
export function readyToSeed(state: SeedTriggerState): boolean {
  return state.loadsApplied > 0 && state.error === null;
}

/**
 * Seed now if the store is ready; otherwise seed as soon as it becomes ready. A launch whose
 * loads never apply data, or whose error is never cleared, does not seed — the next launch's
 * bootstrap retries.
 */
export function seedWhenLoaded<S extends SeedTriggerState>(deps: SeedTriggerDeps<S>): void {
  const { getState, subscribe, seed } = deps;
  const fire = () => {
    void seed().catch(() => {});
  };

  if (readyToSeed(getState())) {
    fire();
    return;
  }

  // `settled` rather than relying on `unsubscribe` being assigned: a subscribe that calls its
  // listener synchronously would otherwise hit the binding before it exists.
  let settled = false;
  let unsubscribe: (() => void) | null = null;
  unsubscribe = subscribe((next) => {
    if (settled || !readyToSeed(next)) return;
    settled = true;
    if (unsubscribe !== null) unsubscribe();
    fire();
  });
  if (settled && unsubscribe !== null) unsubscribe();
}
