import {
  DEPTH_CONSENT_COPY,
  depthConsentControl,
  parseDepthConsentStatus,
} from '../depthConsent';
import { APP_STANCE_NOTE } from '../appStance';

// GOO-745: the state of the per-part go-deeper control, decided in a covered helper.

describe('parseDepthConsentStatus', () => {
  it.each(['not_yet', 'granted', 'revoked'])('accepts %s', (status) => {
    expect(parseDepthConsentStatus(status)).toBe(status);
  });

  it.each([null, undefined, '', 'yes', 3, {}])('refuses %p', (raw) => {
    expect(parseDepthConsentStatus(raw)).toBeNull();
  });
});

describe('depthConsentControl', () => {
  it('is shown by default now that GOO-711 has signed off the copy', () => {
    expect(depthConsentControl({ kind: 'ready', status: 'not_yet' })?.nextStatus).toBe('granted');
  });

  it('revokes with a label that reads as stopping, not declining (GOO-711)', () => {
    expect(DEPTH_CONSENT_COPY.revokeAction).toBe('Stop going deeper');
  });

  it('carries the app\'s stance note', () => {
    expect(DEPTH_CONSENT_COPY.stanceNote).toBe(APP_STANCE_NOTE);
  });

  it('shows nothing while the GOO-711 copy review flag is off', () => {
    expect(depthConsentControl({ kind: 'ready', status: 'granted' }, false)).toBeNull();
    expect(depthConsentControl({ kind: 'loading' }, false)).toBeNull();
  });

  it('offers to allow going deeper when nothing is granted', () => {
    for (const status of ['not_yet', 'revoked'] as const) {
      expect(depthConsentControl({ kind: 'ready', status }, true)).toEqual({
        title: DEPTH_CONSENT_COPY.title,
        subtitle: DEPTH_CONSENT_COPY.notGrantedSubtitle,
        actionLabel: DEPTH_CONSENT_COPY.grantAction,
        nextStatus: 'granted',
      });
    }
  });

  it('offers to stop at any time once granted', () => {
    expect(depthConsentControl({ kind: 'ready', status: 'granted' }, true)).toEqual({
      title: DEPTH_CONSENT_COPY.title,
      subtitle: DEPTH_CONSENT_COPY.grantedSubtitle,
      actionLabel: DEPTH_CONSENT_COPY.revokeAction,
      nextStatus: 'revoked',
    });
  });

  it('offers no action while loading, saving, or after a failed read', () => {
    for (const state of [{ kind: 'loading' }, { kind: 'saving' }, { kind: 'unavailable' }] as const) {
      const control = depthConsentControl(state, true);
      expect(control?.actionLabel).toBeNull();
      expect(control?.nextStatus).toBeNull();
    }
    expect(depthConsentControl({ kind: 'loading' }, true)?.subtitle).toBe(DEPTH_CONSENT_COPY.loadingSubtitle);
    expect(depthConsentControl({ kind: 'saving' }, true)?.subtitle).toBe(DEPTH_CONSENT_COPY.savingSubtitle);
    expect(depthConsentControl({ kind: 'unavailable' }, true)?.subtitle).toBe(DEPTH_CONSENT_COPY.unavailableSubtitle);
  });
});
