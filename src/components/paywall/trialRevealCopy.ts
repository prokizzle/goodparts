/**
 * The trial reveal's words (GOO-1150 on the upgrade screen, GOO-1151 for the trial notices; parent
 * GOO-1148), and the one place they live. Copy approved by Nick, 2026-10-22.
 *
 * The reveal shows only when the upgrade screen opens from a trial-ending source (`trial_gate`:
 * the record tap, a save refused as over the trial, a letter) and the reveal is eligible.
 * Settings and the upgrade button keep today's screen. The stays-readable line appears only while
 * STAYS_READABLE_AFTER_TRIAL holds (services/trialReveal.ts, pinned by
 * backend/supabase/tests/trial_exhausted_reads_test.sql).
 */
import type { PaywallSource } from '../../services/posthogEvents';
import type { TrialReveal } from '../../services/trialReveal';

/** Leads the open question, which follows on its own line in the question's own words. */
export const REVEAL_QUESTION_LEAD = 'GoodParts is still curious about this:';
export const REVEAL_STAYS_READABLE = "Whatever you choose, everything you've recorded stays yours to read.";

/** Home, once, after the fourth free entry is admitted (GOO-1151). Calm: no countdown, no loss. */
export const TRIAL_ONE_LEFT = 'You have one free entry left.';
/** Follows TRIAL_ONE_LEFT only while STAYS_READABLE_AFTER_TRIAL holds. */
export const TRIAL_ONE_LEFT_STAYS = "What you've recorded stays yours to read, whatever you choose.";
export const TRIAL_ONE_LEFT_DISMISS = 'Dismiss';
/** The fifth entry's completed view, once (GOO-1151). */
export const TRIAL_CLOSE_LINE = 'That was your last free entry.';
/** Opens the upgrade screen as `trial_gate`, so it carries the reveal. */
export const TRIAL_CLOSE_LINK = 'See GoodParts Pro';

/** The one-left line, with the stays-readable clause only when it can be claimed. */
export function trialOneLeftLine(staysReadable: boolean): string {
  return staysReadable ? `${TRIAL_ONE_LEFT} ${TRIAL_ONE_LEFT_STAYS}` : TRIAL_ONE_LEFT;
}

export interface PaywallRevealBlock {
  readonly partsLine: string;
  readonly question: string | null;
  readonly staysReadableLine: string | null;
  /** The whole block as one sentence group, so a screen reader reads it once, before the plans. */
  readonly accessibilityLabel: string;
}

/** "You've met A.", "You've met A and B.", "You've met A, B and C." */
export function revealPartsLine(names: readonly string[]): string {
  const last = names[names.length - 1];
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${last}` : last;
  return `You've met ${list}.`;
}

/** The block above the plans, or null for today's screen. */
export function paywallRevealBlock(
  source: PaywallSource,
  reveal: TrialReveal | null | undefined,
): PaywallRevealBlock | null {
  if (source !== 'trial_gate' || reveal?.kind !== 'eligible') return null;
  const partsLine = revealPartsLine(reveal.partNames);
  const staysReadableLine = reveal.staysReadable ? REVEAL_STAYS_READABLE : null;
  const spoken = [
    partsLine,
    ...(reveal.openQuestion ? [REVEAL_QUESTION_LEAD, reveal.openQuestion] : []),
    ...(staysReadableLine ? [staysReadableLine] : []),
  ];
  return { partsLine, question: reveal.openQuestion, staysReadableLine, accessibilityLabel: spoken.join(' ') };
}
