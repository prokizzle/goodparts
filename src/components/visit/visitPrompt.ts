/**
 * Which unblending prompt a part Visit asks (GOO-609).
 *
 * THE DEPTH GATE IS HELD HERE, AND ONLY HERE. The exile prompt turns toward what a protector
 * guards, so it is offered only once the part's go-deeper consent is 'granted' (GOO-694, the
 * control is GOO-745). create_visit checks the prompt id against the part prompts and nothing
 * else, so it accepts the exile prompt for any part, whatever its consent.
 *
 * An exile's one prompt is exile-forward, so without a grant it has no prompt to offer, and the
 * Visit is `unavailable`: the part detail shows no Visit for it (the owner's call, GOO-609). It is
 * not given another role's prompt, since each is written for its own role.
 *
 * Pure. USE_SUPABASE is not read here, because importing the config builds the client; the
 * screen passes it into the consent load's `enabled`.
 */

import {
  DEPTH_CONSENT_COPY_REVIEWED,
  DEPTH_CONSENT_HINT_COPY_REVIEWED,
  DEPTH_CONSENT_SHEET_COPY_REVIEWED,
  type DepthConsentStatus,
} from '../../data/depthConsent';
import { unblendingPromptsFor, type UnblendingPrompt } from '../../data/unblendingPrompts';
import type { KeyedLoadView } from '../../hooks/useKeyedLoad';

/** The consent answer the prompt choice may act on. A failed read settles with no status. */
export type ConsentRead =
  | { kind: 'not_needed' }
  | { kind: 'loading' }
  | { kind: 'settled'; status: DepthConsentStatus | null };

export type VisitPromptChoice =
  | { kind: 'waiting' }
  | { kind: 'unavailable' }
  | { kind: 'ready'; prompt: UnblendingPrompt };

const NOT_NEEDED = { kind: 'not_needed' } as const;
const LOADING = { kind: 'loading' } as const;
const WAITING = { kind: 'waiting' } as const;
const UNAVAILABLE = { kind: 'unavailable' } as const;

/**
 * The prompt library's key for a part's role. The store lower-cases `roleCategory` (mappers.ts
 * rowToPart), but the library is keyed by the upper-case enum and matches exactly, so an unkeyed
 * role would give every part the UNKNOWN prompt.
 */
export function visitRoleKey(roleCategory: string | null | undefined): string {
  return (roleCategory ?? '').trim().toUpperCase();
}

export function roleOffersExileForward(roleCategory: string | null | undefined): boolean {
  return unblendingPromptsFor(visitRoleKey(roleCategory)).some((p) => p.exileForward);
}

/** Whether the Visit must read the part's consent. With unreviewed copy it can never be granted. */
export function visitConsentNeeded(
  roleCategory: string | null | undefined,
  reviewed: boolean = DEPTH_CONSENT_COPY_REVIEWED,
): boolean {
  return reviewed && roleOffersExileForward(roleCategory);
}

/**
 * The consent read as the prompt choice sees it. The screen reads the consent load's view only
 * through this.
 *
 * `useKeyedLoad` with `enabled` false never settles: its view stays 'loading' (viewKeyedLoad).
 * A part that needs no read is therefore `not_needed`, whatever the view says, or the Visit
 * would wait on it forever.
 */
export function consentReadFrom(needed: boolean, view: KeyedLoadView<DepthConsentStatus>): ConsentRead {
  if (!needed) return NOT_NEEDED;
  if (view.status === 'loading') return LOADING;
  return { kind: 'settled', status: view.status === 'ready' ? view.value : null };
}

/**
 * The read once the part's go-deeper row has written a change on the same screen
 * (depthConsentChanged). The change is newer than the read, so it wins. A part that needs no read
 * ignores it.
 */
export function consentReadWithChange(read: ConsentRead, changed: DepthConsentStatus | null): ConsentRead {
  return read.kind === 'not_needed' || changed === null ? read : { kind: 'settled', status: changed };
}

/** Yes only for a settled 'granted'. 'not_yet', 'revoked', a failed read and no read are all no. */
export function mayOfferExileForward(
  read: ConsentRead,
  reviewed: boolean = DEPTH_CONSENT_COPY_REVIEWED,
): boolean {
  return reviewed && read.kind === 'settled' && read.status === 'granted';
}

/**
 * The prompt to ask; `waiting` until the consent read has settled; `unavailable` when the gate
 * leaves the role no prompt (an exile without a grant). An unrecognised role gets the UNKNOWN
 * prompt from the library.
 */
export function visitPromptChoice(
  roleCategory: string | null | undefined,
  read: ConsentRead,
  reviewed: boolean = DEPTH_CONSENT_COPY_REVIEWED,
): VisitPromptChoice {
  if (read.kind === 'loading') return WAITING;
  const allowed = mayOfferExileForward(read, reviewed);
  const offered = unblendingPromptsFor(visitRoleKey(roleCategory)).find((p) => allowed || !p.exileForward);
  return offered ? { kind: 'ready', prompt: offered } : UNAVAILABLE;
}

/** A read that grants nothing, for a surface that reads no consent. */
const NO_GRANT: ConsentRead = { kind: 'settled', status: null };

/**
 * Whether a part's role has a Visit prompt that asks no go-deeper consent: no for an exile, whose
 * one prompt turns toward the hurt. A surface that reads no consent offers only such parts, and the
 * part detail stays the only door to an exile (the self-finding handoff GOO-707, the letter picker
 * GOO-787).
 */
export function roleOpenWithoutConsent(roleCategory: string | null | undefined): boolean {
  return visitPromptChoice(roleCategory, NO_GRANT).kind === 'ready';
}

/**
 * Whether the Visit area shows its one-line hint pointing to the go-deeper row (GOO-978): only for
 * a part the gate leaves without a Visit (an exile) whose consent read settled as 'not_yet' or
 * 'revoked'. Not while loading, and not after a failed read, where the row says it could not load.
 * Off until DEPTH_CONSENT_HINT_COPY_REVIEWED is set, and until DEPTH_CONSENT_SHEET_COPY_REVIEWED is
 * too: before that the row offers no grant, so the hint would point at nothing.
 */
export function visitDepthHintShown(
  roleCategory: string | null | undefined,
  read: ConsentRead,
  hintReviewed: boolean = DEPTH_CONSENT_HINT_COPY_REVIEWED,
  reviewed: boolean = DEPTH_CONSENT_COPY_REVIEWED,
  sheetReviewed: boolean = DEPTH_CONSENT_SHEET_COPY_REVIEWED,
): boolean {
  if (!hintReviewed || !reviewed || !sheetReviewed) return false;
  if (read.kind !== 'settled' || read.status === null) return false;
  return visitPromptChoice(roleCategory, read, reviewed).kind === 'unavailable';
}
