/**
 * Tells the Visit's entry and screen about a go-deeper consent the part's consent row just wrote
 * (GOO-609, GOO-745). The row and the Visit each read the consent once, so without this a revoke
 * on part detail would leave Visit on screen, and a grant would not offer it until a reload.
 *
 * A module-level listener set, as visitSaved.ts keeps one. setPartDepthConsent notifies only once
 * the server has taken the write, and each listener takes only its own part's changes. It lives
 * in data/ so src/supabase can notify without importing a component.
 */

import type { DepthConsentStatus } from './depthConsent';

export interface DepthConsentChange {
  readonly partId: string;
  readonly status: DepthConsentStatus;
}

type DepthConsentChangedListener = (change: DepthConsentChange) => void;

const listeners = new Set<DepthConsentChangedListener>();

export function subscribeDepthConsentChanged(listener: DepthConsentChangedListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifyDepthConsentChanged(change: DepthConsentChange): void {
  listeners.forEach((listener) => listener(change));
}
