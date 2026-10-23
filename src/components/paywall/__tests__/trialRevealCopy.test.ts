import {
  REVEAL_QUESTION_LEAD,
  REVEAL_STAYS_READABLE,
  TRIAL_ONE_LEFT,
  TRIAL_ONE_LEFT_STAYS,
  paywallRevealBlock,
  trialOneLeftLine,
  revealPartsLine,
} from '../trialRevealCopy';
import type { TrialReveal } from '../../../services/trialReveal';

function eligible(over: Partial<Extract<TrialReveal, { kind: 'eligible' }>> = {}): TrialReveal {
  return {
    kind: 'eligible',
    partNames: ['The Planner', 'The Quiet One'],
    openQuestion: 'What is the Planner protecting you from?',
    systemHint: false,
    staysReadable: true,
    trialMoment: 'exhausted',
    ...over,
  };
}

describe('revealPartsLine', () => {
  it('names one, two or three parts as a sentence', () => {
    expect(revealPartsLine(['The Planner'])).toBe("You've met The Planner.");
    expect(revealPartsLine(['The Planner', 'The Quiet One'])).toBe("You've met The Planner and The Quiet One.");
    expect(revealPartsLine(['The Planner', 'The Quiet One', 'The Critic'])).toBe(
      "You've met The Planner, The Quiet One and The Critic.",
    );
  });
});

describe('paywallRevealBlock', () => {
  it('builds the block for a trial-ending opening, with the question and the stays-readable line', () => {
    expect(paywallRevealBlock('trial_gate', eligible())).toEqual({
      partsLine: "You've met The Planner and The Quiet One.",
      question: 'What is the Planner protecting you from?',
      staysReadableLine: REVEAL_STAYS_READABLE,
      accessibilityLabel: [
        "You've met The Planner and The Quiet One.",
        REVEAL_QUESTION_LEAD,
        'What is the Planner protecting you from?',
        REVEAL_STAYS_READABLE,
      ].join(' '),
    });
  });

  it('leaves out the question and the stays-readable line when the reveal has neither', () => {
    const block = paywallRevealBlock(
      'trial_gate',
      eligible({ partNames: ['A', 'B', 'C'], openQuestion: null, staysReadable: false }),
    );
    expect(block).toEqual({
      partsLine: "You've met A, B and C.",
      question: null,
      staysReadableLine: null,
      accessibilityLabel: "You've met A, B and C.",
    });
  });

  it('is null for a generic reveal, no reveal, and every opening that is not the trial gate', () => {
    expect(paywallRevealBlock('trial_gate', { kind: 'generic', trialMoment: 'exhausted' })).toBeNull();
    expect(paywallRevealBlock('trial_gate', null)).toBeNull();
    expect(paywallRevealBlock('trial_gate', undefined)).toBeNull();
    expect(paywallRevealBlock('settings', eligible())).toBeNull();
    expect(paywallRevealBlock('upgrade_button', eligible())).toBeNull();
  });
});

describe('trialOneLeftLine', () => {
  it('adds the stays-readable clause only when it can be claimed', () => {
    expect(trialOneLeftLine(true)).toBe(`${TRIAL_ONE_LEFT} ${TRIAL_ONE_LEFT_STAYS}`);
    expect(trialOneLeftLine(false)).toBe(TRIAL_ONE_LEFT);
  });
});
