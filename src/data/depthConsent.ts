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

export function parseDepthConsentStatus(raw: unknown): DepthConsentStatus | null {
  return typeof raw === 'string' && (STATUSES as readonly string[]).includes(raw)
    ? (raw as DepthConsentStatus)
    : null;
}

export type DepthConsentState =
  | { kind: 'loading' }
  | { kind: 'saving' }
  | { kind: 'unavailable' }
  | { kind: 'ready'; status: DepthConsentStatus };

export interface DepthConsentControl {
  title: string;
  subtitle: string;
  /** Null when there is nothing to tap: loading, saving, or a failed read. */
  actionLabel: string | null;
  nextStatus: DepthConsentStatus | null;
}

/** What the part screen's go-deeper control shows, or null to show nothing. */
export function depthConsentControl(
  state: DepthConsentState,
  reviewed: boolean = DEPTH_CONSENT_COPY_REVIEWED,
): DepthConsentControl | null {
  if (!reviewed) return null;
  const title = DEPTH_CONSENT_COPY.title;
  if (state.kind !== 'ready') {
    const subtitle =
      state.kind === 'loading'
        ? DEPTH_CONSENT_COPY.loadingSubtitle
        : state.kind === 'saving'
          ? DEPTH_CONSENT_COPY.savingSubtitle
          : DEPTH_CONSENT_COPY.unavailableSubtitle;
    return { title, subtitle, actionLabel: null, nextStatus: null };
  }
  if (state.status === 'granted') {
    return {
      title,
      subtitle: DEPTH_CONSENT_COPY.grantedSubtitle,
      actionLabel: DEPTH_CONSENT_COPY.revokeAction,
      nextStatus: 'revoked',
    };
  }
  return {
    title,
    subtitle: DEPTH_CONSENT_COPY.notGrantedSubtitle,
    actionLabel: DEPTH_CONSENT_COPY.grantAction,
    nextStatus: 'granted',
  };
}
