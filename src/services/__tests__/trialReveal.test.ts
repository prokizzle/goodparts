import {
  STAYS_READABLE_AFTER_TRIAL,
  TRIAL_REVEAL_MAX_PARTS,
  trialMoment,
  trialReveal,
  type TrialRevealInputs,
} from '../trialReveal';
import { TRIAL_LIMIT } from '../../data/trial';

const day = (n: number) => new Date(Date.UTC(2026, 9, n));

function inputs(overrides: Partial<TrialRevealInputs> = {}): TrialRevealInputs {
  return {
    parts: [
      { name: 'The Planner', lastSeen: day(10) },
      { name: 'The Quiet One', lastSeen: day(12) },
    ],
    openQuestion: 'What is the Planner protecting you from?',
    hasVisibleSystemEdge: false,
    os: 'web',
    trialEntriesUsed: TRIAL_LIMIT,
    subscribed: false,
    paywallOn: true,
    ...overrides,
  };
}

describe('trialMoment', () => {
  // Only a platform without a store counts free entries since goodparts-91h: these pin the moments
  // of that counting path.
  const free = { os: 'web', subscribed: false, paywallOn: true };

  // goodparts-7sf, goodparts-91h: a store platform has no free entries, so no moment ever fires
  // there. The paywall's parts reveal, the "one free entry left" notice and the "last free entry"
  // notice are retired on iOS and Android.
  it.each(['ios', 'android'])('is always none on %s, whatever the count', (os) => {
    for (const trialEntriesUsed of [0, TRIAL_LIMIT - 1, TRIAL_LIMIT, TRIAL_LIMIT + 2, null]) {
      expect(trialMoment({ ...free, os, trialEntriesUsed })).toBe('none');
    }
  });

  it.each(['ios', 'android'])('gives %s no reveal on the paywall', (os) => {
    expect(trialReveal(inputs({ os }))).toEqual({ kind: 'generic', trialMoment: 'none' });
  });

  it('is one_left with exactly one free entry to go', () => {
    expect(trialMoment({ ...free, trialEntriesUsed: TRIAL_LIMIT - 1 })).toBe('one_left');
  });

  it('is exhausted at and past the limit', () => {
    expect(trialMoment({ ...free, trialEntriesUsed: TRIAL_LIMIT })).toBe('exhausted');
    expect(trialMoment({ ...free, trialEntriesUsed: TRIAL_LIMIT + 2 })).toBe('exhausted');
  });

  it('is none earlier in the trial', () => {
    expect(trialMoment({ ...free, trialEntriesUsed: 0 })).toBe('none');
    expect(trialMoment({ ...free, trialEntriesUsed: TRIAL_LIMIT - 2 })).toBe('none');
  });

  it('is none for a subscriber, with the paywall switch off, or with an unread count', () => {
    expect(trialMoment({ ...free, subscribed: true, trialEntriesUsed: TRIAL_LIMIT })).toBe('none');
    expect(trialMoment({ ...free, paywallOn: false, trialEntriesUsed: TRIAL_LIMIT - 1 })).toBe('none');
    expect(trialMoment({ ...free, trialEntriesUsed: null })).toBe('none');
  });
});

describe('trialReveal', () => {
  it('reveals the parts most recently seen first, with the open question', () => {
    expect(trialReveal(inputs())).toEqual({
      kind: 'eligible',
      partNames: ['The Quiet One', 'The Planner'],
      openQuestion: 'What is the Planner protecting you from?',
      systemHint: false,
      staysReadable: STAYS_READABLE_AFTER_TRIAL,
      trialMoment: 'exhausted',
    });
  });

  it('caps the parts and orders undated ones last, in their given order', () => {
    const reveal = trialReveal(
      inputs({
        parts: [
          { name: 'Undated A' },
          { name: 'Old', lastSeen: day(1) },
          { name: 'First seen only', firstSeen: day(5) },
          { name: 'Undated B' },
          { name: 'Newest', lastSeen: day(20) },
        ],
      }),
    );
    expect(reveal.kind === 'eligible' && reveal.partNames).toEqual(['Newest', 'First seen only', 'Old']);
    expect(TRIAL_REVEAL_MAX_PARTS).toBe(3);

    const undated = trialReveal(inputs({ parts: [{ name: 'Undated A' }, { name: 'Undated B' }] }));
    expect(undated.kind === 'eligible' && undated.partNames).toEqual(['Undated A', 'Undated B']);
  });

  it('trims names and drops blank ones and case-insensitive repeats', () => {
    const reveal = trialReveal(
      inputs({
        parts: [
          { name: '  The Planner ', lastSeen: day(3) },
          { name: '   ', lastSeen: day(9) },
          { name: 'the planner', lastSeen: day(2) },
        ],
      }),
    );
    expect(reveal.kind === 'eligible' && reveal.partNames).toEqual(['The Planner']);
  });

  it('omits a blank or missing open question and carries the system hint', () => {
    const reveal = trialReveal(inputs({ openQuestion: '  ', hasVisibleSystemEdge: true }));
    expect(reveal).toMatchObject({ kind: 'eligible', openQuestion: null, systemHint: true });
    expect(trialReveal(inputs({ openQuestion: null }))).toMatchObject({ openQuestion: null });
  });

  it('falls back to generic with no named part, keeping the trial moment', () => {
    expect(trialReveal(inputs({ parts: [] }))).toEqual({ kind: 'generic', trialMoment: 'exhausted' });
    expect(trialReveal(inputs({ parts: [{ name: ' ' }], trialEntriesUsed: null }))).toEqual({
      kind: 'generic',
      trialMoment: 'none',
    });
  });
});

describe('STAYS_READABLE_AFTER_TRIAL', () => {
  // Pinned server-side by backend/supabase/tests/trial_exhausted_reads_test.sql. If that test ever
  // has to change because a read is gated, set this to false and file the gap (GOO-1149).
  it('is true', () => {
    expect(STAYS_READABLE_AFTER_TRIAL).toBe(true);
  });
});
