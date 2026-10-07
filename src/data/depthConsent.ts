/**
 * Per-part "go deeper" consent for exile-forward reflection (GOO-745, the UI half of GOO-694).
 *
 * The worker's depth gate (backend/worker/src/stages/depthGate.ts) allows exile-forward reflection
 * only for a part whose consent is 'granted'. The user sets and reads it through
 * set_part_depth_consent and get_part_depth_consent. 'revoked' and 'not_yet' both mean no.
 *
 * THE COPY WAS REVIEWED UNDER THE OWNER PATH, NOT BY A CLINICIAN (GOO-711, 2026-09-25). The owner
 * accepted the residual clinical-tone risk in writing, the App Store / wellness-claims review
 * passed, and the revoke label was changed to "Stop going deeper". Never describe this as licensed
 * clinical review. A wording change goes back through GOO-711 before it ships; setting
 * DEPTH_CONSENT_COPY_REVIEWED to false hides the control again.
 */

import { APP_STANCE_NOTE } from './appStance';

export type DepthConsentStatus = 'not_yet' | 'granted' | 'revoked';

const STATUSES: readonly DepthConsentStatus[] = ['not_yet', 'granted', 'revoked'];

/** Set by the enabling commit after the GOO-711 owner review. False hides the control. */
export const DEPTH_CONSENT_COPY_REVIEWED = true;

/** Reviewed wording (GOO-711). Journaling language: no diagnosis, no promise of an outcome. */
export const DEPTH_CONSENT_COPY = {
  title: 'Going deeper with this part',
  notGrantedSubtitle:
    'Reflections stay with what this part shows you. You can change this at any time.',
  grantedSubtitle:
    'Reflections may gently turn toward what this part protects. You can stop this at any time.',
  grantAction: 'Allow going deeper',
  revokeAction: 'Stop going deeper',
  loadingSubtitle: 'Checking…',
  savingSubtitle: 'Saving…',
  unavailableSubtitle: 'This setting could not be loaded. Try again later.',
  failureTitle: 'Couldn’t save',
  failureMessage: 'Your choice for this part was not saved. Check your connection and try again.',
  /** Shown under the control, so it is never the only context for its IFS language (GOO-711). */
  stanceNote: APP_STANCE_NOTE,
} as const;

/**
 * Signed off on 2026-10-07 by the owner (Nick) under the GOO-711 owner path, not by a clinician:
 * DEPTH_CONSENT_SHEET_COPY and the every-grant sheet (GOO-978). Every grant passes through that
 * sheet, so setting this back to false means nothing can be granted: the row then shows only for a
 * part already granted, to keep its revoke one tap away, with no (i) and no sheet, and no
 * unreviewed string reaches the screen. A wording change goes back through GOO-711 before it ships.
 */
export const DEPTH_CONSENT_SHEET_COPY_REVIEWED = true;

/**
 * GOO-978 strings for the checkbox row's explanation sheet: 'Not now' and the (i) label, accepted
 * under the GOO-711 owner path on 2026-10-07. Gated by DEPTH_CONSENT_SHEET_COPY_REVIEWED.
 */
export const DEPTH_CONSENT_SHEET_COPY = {
  declineAction: 'Not now',
  infoLabel: 'About going deeper',
} as const;

/**
 * Set only after the GOO-711 owner path signs off DEPTH_CONSENT_HINT_COPY (GOO-978). False hides
 * the hint by the Visit area; nothing else depends on it.
 */
export const DEPTH_CONSENT_HINT_COPY_REVIEWED = false;

/** Draft, awaiting owner review (GOO-978). Points an exile with no consent to the row below. */
export const DEPTH_CONSENT_HINT_COPY = {
  visitHint: 'To visit this part, allow going deeper below.',
} as const;

export function parseDepthConsentStatus(raw: unknown): DepthConsentStatus | null {
  return typeof raw === 'string' && (STATUSES as readonly string[]).includes(raw)
    ? (raw as DepthConsentStatus)
    : null;
}

export type DepthConsentState =
  | { kind: 'loading' }
  /** `status` is the value being written, so the checkbox shows it while the save is in flight. */
  | { kind: 'saving'; status: DepthConsentStatus }
  | { kind: 'unavailable' }
  | { kind: 'ready'; status: DepthConsentStatus };

/** The checkbox row (GOO-978). Never pre-checked: only a settled or saving 'granted' is checked. */
export interface DepthConsentControl {
  checked: boolean;
  /** True while loading, saving, or after a failed read: there is nothing to change yet. */
  disabled: boolean;
  subtitle: string;
}

const PENDING_SUBTITLES = {
  loading: DEPTH_CONSENT_COPY.loadingSubtitle,
  saving: DEPTH_CONSENT_COPY.savingSubtitle,
  unavailable: DEPTH_CONSENT_COPY.unavailableSubtitle,
} as const;

/**
 * What the part screen's go-deeper checkbox shows, or null to show nothing. With the sheet copy
 * unreviewed it shows only for a granted part, so the revoke stays reachable and no grant is offered.
 */
export function depthConsentControl(
  state: DepthConsentState,
  reviewed: boolean = DEPTH_CONSENT_COPY_REVIEWED,
  sheetReviewed: boolean = DEPTH_CONSENT_SHEET_COPY_REVIEWED,
): DepthConsentControl | null {
  if (!reviewed) return null;
  const granted = (state.kind === 'ready' || state.kind === 'saving') && state.status === 'granted';
  if (!sheetReviewed && !granted) return null;
  if (state.kind !== 'ready') {
    return { checked: granted, disabled: true, subtitle: PENDING_SUBTITLES[state.kind] };
  }
  return {
    checked: granted,
    disabled: false,
    subtitle: granted ? DEPTH_CONSENT_COPY.grantedSubtitle : DEPTH_CONSENT_COPY.notGrantedSubtitle,
  };
}

/** For accessibilityState.busy: a read or a write is in flight. */
export function depthConsentBusy(state: DepthConsentState): boolean {
  return state.kind === 'loading' || state.kind === 'saving';
}

export type DepthConsentToggle =
  | { kind: 'confirm'; next: 'granted' }
  | { kind: 'write'; next: 'revoked' };

/**
 * What tapping the checkbox does (GOO-978). Every grant opens the explanation sheet and takes
 * effect only on its confirm; a revoke writes at once, in one tap (GOO-711 safeguards).
 */
export function depthConsentToggle(current: DepthConsentStatus): DepthConsentToggle {
  return current === 'granted' ? { kind: 'write', next: 'revoked' } : { kind: 'confirm', next: 'granted' };
}

/** Whether the explanation sheet offers its grant button: a settled answer that is not granted. */
export function depthConsentSheetCanGrant(state: DepthConsentState): boolean {
  return state.kind === 'ready' && state.status !== 'granted';
}
