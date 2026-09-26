import { SELF_FINDING_COPY, SELF_FINDING_LABELS, SELF_FINDING_LABEL_WORDS } from '../selfFindingCopy';

// GOO-706: every word the self-finding practice shows or speaks. It ships live and is reviewed in
// the PR, so these hold the rules the review would otherwise catch by eye: Self is never a thing to
// find or measure (decision 017), nothing clinical (App Store 1.4.1), and nothing that counts,
// scores or strings practices together (decision 018).

/** Every string the flow can produce, the built ones with a neutral value filled in. */
const EVERY_STRING: [string, string][] = [
  ...Object.entries(SELF_FINDING_COPY),
  ...SELF_FINDING_LABEL_WORDS.map((word): [string, string] => [`label ${word}`, word]),
  ['dated row lead', SELF_FINDING_LABELS.rowLead('Thu, Sep 24')],
  ['undated row lead', SELF_FINDING_LABELS.rowLead(null)],
  ['row word', SELF_FINDING_LABELS.rowWord('calm')],
  ['handoff row', SELF_FINDING_LABELS.handoffRow('The Planner')],
];

describe('SELF_FINDING_COPY', () => {
  it.each([
    ['Self-energy', /self[\s-]?energy/i],
    ['Self', /\bself\b/i],
    ['therapy', /therap/i],
    ['healing', /heal/i],
    ['diagnosis', /diagnos/i],
    ['treatment', /treat/i],
    ['symptom', /symptom/i],
    ['anxiety', /anxi/i],
    ['score', /score/i],
    ['streak', /streak/i],
    ['average', /average/i],
    ['progress', /progress/i],
    ['level', /\blevel\b/i],
    ['a total', /\btotal\b/i],
    ['a count', /\bcounts?\b/i],
    ['a number of practices', /\d+\s+(practices?|times?|days?)/i],
  ])('never says %s', (_label, pattern) => {
    for (const [key, text] of EVERY_STRING) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(pattern) });
    }
  });

  // Vale: curly apostrophes and no spaced em dash.
  it('writes apostrophes curly and never spaces a dash', () => {
    for (const [key, text] of EVERY_STRING) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(/'|\s[—–]\s/) });
    }
  });

  // A hint says what the control does, not how to operate it.
  it('describes a result, never a gesture, in its hints', () => {
    const hints = Object.entries(SELF_FINDING_COPY).filter(([key]) => key.endsWith('Hint'));
    expect(hints.length).toBeGreaterThan(0);
    for (const [key, text] of hints) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(/\b(tap|press|swipe|click|double)/i) });
    }
  });

  it('says the entry never uses the microphone', () => {
    expect(SELF_FINDING_COPY.entryHint).toContain('The microphone is not used.');
  });

  it('has its own line for every failed save', () => {
    const failures = [
      SELF_FINDING_COPY.failedRetry,
      SELF_FINDING_COPY.failedClock,
      SELF_FINDING_COPY.failedRejected,
      SELF_FINDING_COPY.failedWithdrawn,
      SELF_FINDING_COPY.failedAccount,
    ];
    expect(new Set(failures).size).toBe(failures.length);
  });
});

describe('the closing words', () => {
  // Stored as create_visit's p_label exactly as written, so a rename strands the saved rows.
  it('are the three the owner chose, in this order', () => {
    expect(SELF_FINDING_LABEL_WORDS).toEqual(['curiosity', 'calm', 'mixed']);
  });

  it('fit the label column', () => {
    for (const word of SELF_FINDING_LABEL_WORDS) expect(word.length).toBeLessThanOrEqual(80);
  });
});

describe('SELF_FINDING_LABELS', () => {
  it('opens a row with its date, or the bare word when it has none', () => {
    expect(SELF_FINDING_LABELS.rowLead('Thu, Sep 24')).toBe('Practice on Thu, Sep 24.');
    expect(SELF_FINDING_LABELS.rowLead(null)).toBe('Practice.');
  });

  it('reads the chosen word', () => {
    expect(SELF_FINDING_LABELS.rowWord('calm')).toBe('You chose calm.');
  });
});
