import { forgetTakeOutcome, settleTakeOutcome } from '../takeOutcomes';

describe('settleTakeOutcome', () => {
  it('records a saved or failed take under its card key, per key', () => {
    const failed = settleTakeOutcome({}, 's1', false);
    expect(failed).toEqual({ s1: 'failed' });
    // A clean stop for another prompt leaves s1's failure standing (GOO-731).
    expect(settleTakeOutcome(failed, 's2', true)).toEqual({ s1: 'failed', s2: 'saved' });
  });
  it('ignores a take started without a card key', () => {
    const outcomes = { s1: 'failed' } as const;
    expect(settleTakeOutcome(outcomes, null, true)).toBe(outcomes);
  });
});

describe('forgetTakeOutcome', () => {
  it('drops only the key a new start was dispatched for', () => {
    expect(forgetTakeOutcome({ s1: 'failed', s2: 'saved' }, 's1')).toEqual({ s2: 'saved' });
  });
  it('returns the same object when there is nothing to forget', () => {
    const outcomes = { s1: 'failed' } as const;
    expect(forgetTakeOutcome(outcomes, 's9')).toBe(outcomes);
    expect(forgetTakeOutcome(outcomes, null)).toBe(outcomes);
  });
});
