import { RECALL_COPY } from '../recallCopy';

// GOO-789: every line recall shows when it does not answer. It ships live and is reviewed in the
// PR, so these hold the rules the review would otherwise catch by eye: honest about what the
// journal holds, nothing clinical (App Store 1.4.1), nothing overconfident, and nothing that
// counts (decision 018).

const EVERY_STRING: [string, string][] = Object.entries(RECALL_COPY);

describe('RECALL_COPY', () => {
  it.each([
    // The Visit and Self-finding lists.
    ['Self-energy', /self[\s-]?energy/i],
    ['Self', /\bself\b/i],
    ['therapy', /therap/i],
    ['healing', /heal/i],
    ['diagnosis', /diagnos/i],
    ['treatment', /treat/i],
    ['symptom', /symptom/i],
    ['anxiety', /anxi/i],
    ['unblend', /unblend/i],
    ['score', /score/i],
    ['streak', /streak/i],
    ['average', /average/i],
    ['progress', /progress/i],
    ['level', /\blevel\b/i],
    ['a total', /\btotal\b/i],
    ['a count', /\bcounts?\b/i],
    // Overconfident framing: a refusal must never sound surer than the journal is.
    ['always', /\balways\b/i],
    ['definitely', /\bdefinitely\b/i],
    ['proves', /\bproves?\b/i],
  ])('never says %s', (_label, pattern) => {
    for (const [key, text] of EVERY_STRING) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(pattern) });
    }
  });

  // Decision 018: nothing here counts anything, so no line carries a number.
  it('holds no digits', () => {
    for (const [key, text] of EVERY_STRING) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(/\d/) });
    }
  });

  // Vale: curly apostrophes and no spaced em dash.
  it('writes apostrophes curly and never spaces a dash', () => {
    for (const [key, text] of EVERY_STRING) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(/'|\s[—–]\s/) });
    }
  });

  // A hint says what a result means, not how to operate a control.
  it('describes a result, never a gesture, in its hints', () => {
    const hints = EVERY_STRING.filter(([key]) => key.endsWith('Hint'));
    expect(hints.length).toBeGreaterThan(0);
    for (const [key, text] of hints) {
      expect({ key, text }).toEqual({
        key,
        text: expect.not.stringMatching(/\b(tap|press|swipe|click|double)/i),
      });
    }
  });

  // A line that fits every failure tells the user nothing, and thin must never read as failed.
  it('has its own line for every outcome that is not an answer', () => {
    const lines = [
      RECALL_COPY.thin,
      RECALL_COPY.failed,
      RECALL_COPY.failedFinal,
      RECALL_COPY.sourceGone,
      RECALL_COPY.cooldown,
      RECALL_COPY.emptyQuestion,
      RECALL_COPY.withdrawn,
      RECALL_COPY.support,
      RECALL_COPY.invalidQuestion,
      RECALL_COPY.rateLimited,
      RECALL_COPY.unavailable,
    ];
    expect(new Set(lines).size).toBe(lines.length);
  });

  it('says a failure answered nothing, so it cannot read as an empty answer', () => {
    expect(RECALL_COPY.failed).toContain('nothing was answered');
    expect(RECALL_COPY.failedFinal).toContain('isn’t shown');
  });

  // GOO-788: an invalid question and the daily cap are refusals with no retry, so neither line may
  // read like the retryable failure or the momentary cooldown.
  it('keeps the invalid question and the daily cap apart from failure and cooldown', () => {
    expect(RECALL_COPY.invalidQuestion).toContain('nothing was answered');
    expect(RECALL_COPY.invalidQuestion).not.toBe(RECALL_COPY.failed);
    expect(RECALL_COPY.rateLimited).toContain('tomorrow');
    expect(RECALL_COPY.rateLimited).not.toMatch(/moment/i);
  });

  // No answer is on screen when the cooldown shows over a refusal, so it must not mention one.
  it('keeps the cooldown about waiting, never about an answer', () => {
    expect(RECALL_COPY.cooldown).not.toMatch(/answer/i);
    expect(RECALL_COPY.invalidQuestion).not.toMatch(/another way|as written/i);
  });

  it('names each citation kind in its spoken label', () => {
    expect([
      RECALL_COPY.citationEntry,
      RECALL_COPY.citationPart,
      RECALL_COPY.citationPerson,
      RECALL_COPY.citationSituation,
    ]).toEqual(['Open entry', 'Open part', 'Open person', 'Open situation']);
  });

  it('says thin data is about the journal, not the user', () => {
    expect(RECALL_COPY.thin).toContain('Your journal');
    expect(RECALL_COPY.thinHint).toContain('entries that have finished');
  });
});
