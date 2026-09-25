import { VISIT_COPY, VISIT_LABELS } from '../visitCopy';

// GOO-609: every word the Visit flow shows or speaks. It ships live and is reviewed in the PR, so
// these hold the rules the review would otherwise have to catch by eye: journaling language, no
// Self, nothing clinical (App Store 1.4.1), and nothing that counts, scores or ranks a Visit
// (decisions 017, 018 and 021).

/** Every string the flow can produce, the built ones with a neutral value filled in. */
const EVERY_STRING: [string, string][] = [
  ...Object.entries(VISIT_COPY),
  ['entry label', VISIT_LABELS.entry('The Planner')],
  ['dated row lead', VISIT_LABELS.rowLead('Thu, Sep 24')],
  ['undated row lead', VISIT_LABELS.rowLead(null)],
  ['row prompt', VISIT_LABELS.rowPrompt('Name the part')],
  ['row stance', VISIT_LABELS.rowStance('curious')],
  ['row note', VISIT_LABELS.rowNote('It wanted a rest.')],
];

describe('VISIT_COPY', () => {
  it.each([
    ['Self-energy', /self[\s-]?energy/i],
    ['Self', /\bSelf\b/],
    ['therapy', /therap/i],
    ['healing', /heal/i],
    ['diagnosis', /diagnos/i],
    ['treatment', /treat/i],
    ['symptom', /symptom/i],
    ['unblend', /unblend/i],
    ['score', /score/i],
    ['streak', /streak/i],
    ['average', /average/i],
    ['progress', /progress/i],
    ['level', /\blevel\b/i],
    ['a count', /\bcounts?\b/i],
    ['a number of visits', /\d+\s+visits?/i],
  ])('never says %s', (_label, pattern) => {
    for (const [key, text] of EVERY_STRING) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(pattern) });
    }
  });

  // Vale: curly apostrophes, as the part screen writes them, and no spaced em dash.
  it('writes apostrophes curly and never spaces a dash', () => {
    for (const [key, text] of EVERY_STRING) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(/'|\s[—–]\s/) });
    }
  });

  // A hint says what the control does, not how to operate it: the screen reader has its own
  // gestures.
  it('describes a result, never a gesture, in its hints', () => {
    const hints = Object.entries(VISIT_COPY).filter(([key]) => key.endsWith('Hint'));
    expect(hints.length).toBeGreaterThan(0);
    for (const [key, text] of hints) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(/\b(tap|press|swipe|click|double)/i) });
    }
    expect(VISIT_COPY.stanceClearHint).toBe('Clears your choice.');
  });

  it('frames the stance as how the user meets the part', () => {
    expect(VISIT_COPY.stanceHeading).toContain('meeting this part');
  });

  it('says what a part without a Visit to offer shows', () => {
    expect(VISIT_COPY.unavailableForPart).toBe('Visits aren’t available for this part right now.');
  });

  // Each refusal is told apart: a message that fits every failure tells the user nothing.
  it('has its own line for every failed save', () => {
    const failures = [
      VISIT_COPY.failedRetry,
      VISIT_COPY.failedClock,
      VISIT_COPY.failedRejected,
      VISIT_COPY.failedWithdrawn,
      VISIT_COPY.failedAccount,
      VISIT_COPY.failedPartGone,
    ];
    expect(new Set(failures).size).toBe(failures.length);
  });
});

describe('VISIT_LABELS', () => {
  it('names the part on the entry, as Reflect names its subject', () => {
    expect(VISIT_LABELS.entry('The Planner')).toBe('Visit The Planner');
  });

  it('opens a row with its date, or the bare word when it has none', () => {
    expect(VISIT_LABELS.rowLead('Thu, Sep 24')).toBe('Visit on Thu, Sep 24.');
    expect(VISIT_LABELS.rowLead(null)).toBe('Visit.');
  });

  // The part screen's own wording for a stance chip (app/part/[id].tsx).
  it('reads the stance as the part screen does, and the note as the user wrote it', () => {
    expect(VISIT_LABELS.rowPrompt('Name the part')).toBe('Name the part.');
    expect(VISIT_LABELS.rowStance('curious')).toBe('How you met this part: curious.');
    expect(VISIT_LABELS.rowNote('It wanted a rest')).toBe('Your note: It wanted a rest');
  });
});
