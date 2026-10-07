import {
  DEPTH_CONSENT_COPY,
  DEPTH_CONSENT_HINT_COPY_REVIEWED,
  DEPTH_CONSENT_SHEET_COPY,
  DEPTH_CONSENT_SHEET_COPY_REVIEWED,
  depthConsentBusy,
  depthConsentControl,
  depthConsentSheetCanGrant,
  depthConsentToggle,
  parseDepthConsentStatus,
  type DepthConsentState,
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
  it('is shown by default for a granted part, so its revoke stays one tap away', () => {
    expect(depthConsentControl({ kind: 'ready', status: 'granted' })).not.toBeNull();
  });

  // GOO-978: the sheet copy is signed off (GOO-711 owner path, 2026-10-07), so by default the row
  // offers a grant, which the sheet then confirms.
  it('offers a grant by default, now the sheet copy is signed off', () => {
    for (const status of ['not_yet', 'revoked'] as const) {
      expect(depthConsentControl({ kind: 'ready', status })).toEqual(
        depthConsentControl({ kind: 'ready', status }, true, true),
      );
      expect(depthConsentControl({ kind: 'ready', status })).toEqual({
        checked: false,
        disabled: false,
        subtitle: DEPTH_CONSENT_COPY.notGrantedSubtitle,
      });
    }
    expect(depthConsentControl({ kind: 'loading' })?.disabled).toBe(true);
  });

  // GOO-978: the sheet's own strings ('Not now', the (i) label) await GOO-711 sign-off, and every
  // grant passes through that sheet. Until then nothing can be granted, so the row shows only to
  // stop a grant already given.
  it('offers no grant while the sheet copy is unreviewed', () => {
    for (const status of ['not_yet', 'revoked'] as const) {
      expect(depthConsentControl({ kind: 'ready', status }, true, false)).toBeNull();
      expect(depthConsentControl({ kind: 'saving', status }, true, false)).toBeNull();
    }
    expect(depthConsentControl({ kind: 'loading' }, true, false)).toBeNull();
    expect(depthConsentControl({ kind: 'unavailable' }, true, false)).toBeNull();
  });

  it('still lets a granted part be revoked while the sheet copy is unreviewed', () => {
    expect(depthConsentControl({ kind: 'ready', status: 'granted' }, true, false)).toEqual({
      checked: true,
      disabled: false,
      subtitle: DEPTH_CONSENT_COPY.grantedSubtitle,
    });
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

  // GOO-978: never pre-checked. 'not_yet' and 'revoked' both read as unchecked.
  it('is unchecked and enabled when nothing is granted', () => {
    for (const status of ['not_yet', 'revoked'] as const) {
      expect(depthConsentControl({ kind: 'ready', status }, true, true)).toEqual({
        checked: false,
        disabled: false,
        subtitle: DEPTH_CONSENT_COPY.notGrantedSubtitle,
      });
    }
  });

  it('is checked and enabled once granted', () => {
    expect(depthConsentControl({ kind: 'ready', status: 'granted' }, true, true)).toEqual({
      checked: true,
      disabled: false,
      subtitle: DEPTH_CONSENT_COPY.grantedSubtitle,
    });
  });

  it('is disabled and unchecked while loading or after a failed read', () => {
    expect(depthConsentControl({ kind: 'loading' }, true, true)).toEqual({
      checked: false,
      disabled: true,
      subtitle: DEPTH_CONSENT_COPY.loadingSubtitle,
    });
    expect(depthConsentControl({ kind: 'unavailable' }, true, true)).toEqual({
      checked: false,
      disabled: true,
      subtitle: DEPTH_CONSENT_COPY.unavailableSubtitle,
    });
  });

  it('shows the value being saved, disabled, while it saves', () => {
    expect(depthConsentControl({ kind: 'saving', status: 'granted' }, true, true)).toEqual({
      checked: true,
      disabled: true,
      subtitle: DEPTH_CONSENT_COPY.savingSubtitle,
    });
    expect(depthConsentControl({ kind: 'saving', status: 'revoked' }, true, true)?.checked).toBe(false);
  });
});

describe('depthConsentBusy', () => {
  it.each<[DepthConsentState, boolean]>([
    [{ kind: 'loading' }, true],
    [{ kind: 'saving', status: 'granted' }, true],
    [{ kind: 'unavailable' }, false],
    [{ kind: 'ready', status: 'not_yet' }, false],
  ])('%p is busy: %p', (state, busy) => {
    expect(depthConsentBusy(state)).toBe(busy);
  });
});

describe('depthConsentToggle', () => {
  // GOO-978 / GOO-711: every grant goes through the explanation sheet; a revoke is one tap.
  it('asks for confirmation before every grant', () => {
    expect(depthConsentToggle('not_yet')).toEqual({ kind: 'confirm', next: 'granted' });
    expect(depthConsentToggle('revoked')).toEqual({ kind: 'confirm', next: 'granted' });
  });

  it('revokes at once, with no confirmation', () => {
    expect(depthConsentToggle('granted')).toEqual({ kind: 'write', next: 'revoked' });
  });
});

describe('depthConsentSheetCanGrant', () => {
  it('offers the grant only for a settled answer that is not already granted', () => {
    expect(depthConsentSheetCanGrant({ kind: 'ready', status: 'not_yet' })).toBe(true);
    expect(depthConsentSheetCanGrant({ kind: 'ready', status: 'revoked' })).toBe(true);
    expect(depthConsentSheetCanGrant({ kind: 'ready', status: 'granted' })).toBe(false);
    expect(depthConsentSheetCanGrant({ kind: 'loading' })).toBe(false);
    expect(depthConsentSheetCanGrant({ kind: 'saving', status: 'granted' })).toBe(false);
    expect(depthConsentSheetCanGrant({ kind: 'unavailable' })).toBe(false);
  });
});

describe('GOO-978 strings and their GOO-711 sign-off', () => {
  it('keeps the Visit-area hint hidden until its copy is reviewed', () => {
    expect(DEPTH_CONSENT_HINT_COPY_REVIEWED).toBe(false);
  });

  it('ships the sheet strings, signed off under the GOO-711 owner path on 2026-10-07', () => {
    expect(DEPTH_CONSENT_SHEET_COPY_REVIEWED).toBe(true);
  });

  it('declines with "Not now" and labels the (i) affordance', () => {
    expect(DEPTH_CONSENT_SHEET_COPY.declineAction).toBe('Not now');
    expect(DEPTH_CONSENT_SHEET_COPY.infoLabel.length).toBeGreaterThan(0);
  });
});
