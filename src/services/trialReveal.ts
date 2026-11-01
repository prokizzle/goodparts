/**
 * The trial reveal (GOO-1149, parent GOO-1148): what the upgrade screen and the trial heads-up can
 * say about this user's own map when the free trial is ending.
 *
 * Pure, from state the app already holds and already shows: the parts in the journal store (the
 * Parts tab lists all of them), the open question home's last card and the widget show, and
 * whether a system edge is on screen. It never reads entry text, makes no network call and keeps
 * no storage. People are never named here (third-party data); parts only. No analytics either:
 * the signed disclosure lists a fixed event set (decision 034).
 *
 * Onboarding's `first_part` answer is not a source. It is an archetype label the app seeds prompts
 * from (services/onboardingProfile.ts), not a part the user has met; once the pipeline names a
 * part it is in the store like every other.
 */
import { TRIAL_LIMIT, usesStoreTrial } from '../data/trial';

/** At most this many part names, so the reveal stays a line, not a list. */
export const TRIAL_REVEAL_MAX_PARTS = 3;

/**
 * Whether a free account past the trial can still read everything it recorded: entries, parts,
 * insights and the system view. Only the admit paths check the trial. Pinned by
 * backend/supabase/tests/trial_exhausted_reads_test.sql; if a read is ever gated, set this to
 * false and file the gap, so no screen claims it.
 */
export const STAYS_READABLE_AFTER_TRIAL = true;

export type TrialMoment = 'one_left' | 'exhausted' | 'none';

export interface TrialMomentInputs {
  /** `Platform.OS`. iOS has no free entries (goodparts-7sf), so no moment and no reveal there. */
  readonly os: string;
  /** Null when the server count has not been read for this account (GOO-547). */
  readonly trialEntriesUsed: number | null;
  readonly subscribed: boolean;
  /** The `paywall` kill switch (GOO-1019). Off means no trial applies, so no moment either. */
  readonly paywallOn: boolean;
}

/** The fields of a store part (FSPart) the reveal reads. */
export interface RevealPart {
  readonly name: string;
  readonly lastSeen?: Date;
  readonly firstSeen?: Date;
}

export interface TrialRevealInputs extends TrialMomentInputs {
  readonly parts: readonly RevealPart[];
  /** The open question the app shows now (services/openQuestion.ts), or null. */
  readonly openQuestion: string | null;
  /** True when at least one system edge is visible to the user. Feeds one optional line, never a count. */
  readonly hasVisibleSystemEdge: boolean;
}

export type TrialReveal =
  | {
      readonly kind: 'eligible';
      readonly partNames: readonly string[];
      readonly openQuestion: string | null;
      readonly systemHint: boolean;
      readonly staysReadable: boolean;
      readonly trialMoment: TrialMoment;
    }
  | { readonly kind: 'generic'; readonly trialMoment: TrialMoment };

/**
 * Where this account stands in the trial, with the same inputs as the record gate
 * (`shouldBlockRecordingForTrial`): `one_left` with one free entry to go, `exhausted` at the limit.
 * An unread count is `none`, failing open like the gate.
 */
export function trialMoment({ os, trialEntriesUsed, subscribed, paywallOn }: TrialMomentInputs): TrialMoment {
  if (usesStoreTrial(os) || !paywallOn || subscribed || trialEntriesUsed === null) return 'none';
  if (trialEntriesUsed >= TRIAL_LIMIT) return 'exhausted';
  return trialEntriesUsed === TRIAL_LIMIT - 1 ? 'one_left' : 'none';
}

function seenAt(part: RevealPart): number {
  return (part.lastSeen ?? part.firstSeen)?.getTime() ?? Number.NEGATIVE_INFINITY;
}

/** Up to TRIAL_REVEAL_MAX_PARTS names, most recently seen first; undated parts last, as given. */
function revealedPartNames(parts: readonly RevealPart[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  const ordered = parts
    .map((part, index) => ({ part, index, at: seenAt(part) }))
    .sort((a, b) => b.at - a.at || a.index - b.index);
  for (const { part } of ordered) {
    const name = part.name.trim();
    const key = name.toLocaleLowerCase();
    if (name === '' || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    if (names.length === TRIAL_REVEAL_MAX_PARTS) break;
  }
  return names;
}

/** The reveal, or `generic` when there is no named part to show (today's screen, no empty slots). */
export function trialReveal(inputs: TrialRevealInputs): TrialReveal {
  const moment = trialMoment(inputs);
  const partNames = revealedPartNames(inputs.parts);
  // A store platform shows no reveal (goodparts-7sf, goodparts-91h): its paywall opens on the first
  // take, before any parts.
  if (usesStoreTrial(inputs.os) || partNames.length === 0) return { kind: 'generic', trialMoment: moment };
  const question = inputs.openQuestion?.trim() ?? '';
  return {
    kind: 'eligible',
    partNames,
    openQuestion: question === '' ? null : question,
    systemHint: inputs.hasVisibleSystemEdge,
    staysReadable: STAYS_READABLE_AFTER_TRIAL,
    trialMoment: moment,
  };
}

