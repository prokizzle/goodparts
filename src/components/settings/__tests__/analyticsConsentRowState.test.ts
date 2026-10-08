import {
  analyticsRowCaption,
  analyticsSwitchDisabled,
  analyticsToggleOn,
  type AnalyticsRowInputs,
} from '../analyticsConsentRowState';

const base: AnalyticsRowInputs = { state: 'none', pending: null, paused: false, failed: false };
const grant = { kind: 'grant', at: 1, version: 'v', channel: 'app_settings' } as const;
const revoke = { kind: 'revoke', at: 2 } as const;

describe('analyticsToggleOn', () => {
  it('follows the gate when nothing is waiting for the ledger', () => {
    expect(analyticsToggleOn({ ...base, state: 'granted' })).toBe(true);
    for (const state of ['none', 'declined', 'withdrawn'] as const) {
      expect(analyticsToggleOn({ ...base, state })).toBe(false);
    }
  });

  it('follows the latest answer before the ledger has it', () => {
    expect(analyticsToggleOn({ ...base, pending: grant })).toBe(true);
    expect(analyticsToggleOn({ ...base, state: 'granted', pending: revoke })).toBe(false);
  });

  it('is off under a withdrawal, whatever was answered', () => {
    expect(analyticsToggleOn({ ...base, state: 'granted', pending: grant, paused: true })).toBe(false);
  });
});

describe('analyticsRowCaption', () => {
  it('says what is sent, and when a grant is still on its way', () => {
    expect(analyticsRowCaption({ ...base, state: 'granted' })).toBe(
      'On. GoodParts sends a fixed list of usage events to PostHog.',
    );
    expect(analyticsRowCaption({ ...base, pending: grant })).toBe('On. Sending starts once GoodParts reaches our server.');
    expect(analyticsRowCaption(base)).toBe('Off. Nothing is sent to PostHog.');
  });

  it('explains a withdrawal, and a change that could not be saved', () => {
    expect(analyticsRowCaption({ ...base, paused: true })).toMatch(/withdrawal is in force/);
    expect(analyticsRowCaption({ ...base, paused: true, failed: true })).toMatch(/Couldn’t save/);
  });
});

describe('while the account controls are unknown (loading, or could not be read)', () => {
  const unknown: AnalyticsRowInputs = { ...base, paused: null };

  it('follows the gate, so a withdrawal the gate knows of still shows off', () => {
    expect(analyticsToggleOn({ ...unknown, state: 'granted' })).toBe(true);
    expect(analyticsToggleOn({ ...unknown, state: 'withdrawn' })).toBe(false);
  });

  it('keeps turning it off available, and holds back turning it on', () => {
    expect(analyticsSwitchDisabled({ ...unknown, state: 'granted' }, false)).toBe(false);
    expect(analyticsSwitchDisabled({ ...unknown, pending: grant }, false)).toBe(false);
    expect(analyticsSwitchDisabled(unknown, false)).toBe(true);
    expect(analyticsRowCaption(unknown)).toBe(
      'Off. Nothing is sent to PostHog. You can turn it on once your account controls load.',
    );
  });
});

describe('analyticsSwitchDisabled', () => {
  it('is enabled both ways when the controls are known and nothing is in force', () => {
    expect(analyticsSwitchDisabled(base, false)).toBe(false);
    expect(analyticsSwitchDisabled({ ...base, state: 'granted' }, false)).toBe(false);
  });

  it('is disabled under a withdrawal, and while a change is being saved', () => {
    expect(analyticsSwitchDisabled({ ...base, paused: true }, false)).toBe(true);
    expect(analyticsSwitchDisabled({ ...base, state: 'granted' }, true)).toBe(true);
  });
});
