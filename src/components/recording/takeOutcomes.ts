/**
 * Whether the last stopped take for each prompt card key was saved (GOO-731). A key is set when
 * its take's WAV write and queue persist settle, and forgotten when a new start for that key is
 * dispatched, so an absent key means "no settled take since this key's last start". Keyed per
 * card rather than holding one "last stop": a clean stop for another prompt must not overwrite
 * this prompt's failed save, which is the whole bug.
 */
export type TakeOutcome = 'saved' | 'failed';
export type TakeOutcomes = Readonly<Record<string, TakeOutcome>>;

/** Record a settled take. A take started without a card key (a free take) has no screen to tell. */
export function settleTakeOutcome(outcomes: TakeOutcomes, key: string | null, saved: boolean): TakeOutcomes {
  if (key === null) return outcomes;
  return { ...outcomes, [key]: saved ? 'saved' : 'failed' };
}

/** A new start for `key` was dispatched: its previous take's outcome no longer speaks for it. */
export function forgetTakeOutcome(outcomes: TakeOutcomes, key: string | null): TakeOutcomes {
  if (key === null || !(key in outcomes)) return outcomes;
  const { [key]: _forgotten, ...rest } = outcomes;
  return rest;
}
