import { LETTER_COPY, LETTER_KIND_LABELS, LETTER_LABELS } from '../letterCopy';

// GOO-787: every word the unsent-letter flow shows or speaks. It ships live and is reviewed in the
// PR, so these hold the rules the review would otherwise catch by eye: a letter is never sent,
// shared or addressed for delivery (backend decision 019), Self is not a part (decision 017),
// nothing clinical (App Store 1.4.1), and nothing counts, scores or strings letters together
// (decision 018).

/** Every string the flow can produce, the built ones with a neutral value filled in. */
const EVERY_STRING: [string, string][] = [
  ...Object.entries(LETTER_COPY),
  ...Object.entries(LETTER_KIND_LABELS).map(([kind, text]): [string, string] => [`kind ${kind}`, text]),
  ['to', LETTER_LABELS.to('The Critic')],
  ['from', LETTER_LABELS.from('The Critic')],
  ['tag', LETTER_LABELS.tag('To Maya')],
  ['card', LETTER_LABELS.card('To Maya', 'Thursday')],
  ['row', LETTER_LABELS.row('To Maya', 'Thursday')],
  ['write to', LETTER_LABELS.writeTo('Maya')],
];

describe('LETTER_COPY', () => {
  it.each([
    ['a send', /\bsend|\bsent to\b/i],
    ['a share', /shar(e|ing)/i],
    ['a recipient', /recipient/i],
    ['a delivery', /deliver/i],
    ['mail', /mail/i],
    ['a text message', /\bsms\b|\btext message/i],
    ['a post', /\bpost/i],
    ['an address', /\baddress\b/i],
    ['Self as a thing', /\bSelf\b|self[\s-]?energy/],
    ['therapy', /therap/i],
    ['healing', /heal/i],
    ['diagnosis', /diagnos/i],
    ['treatment', /treat/i],
    ['score', /score/i],
    ['streak', /streak/i],
    ['progress', /progress/i],
    ['a total', /\btotal\b/i],
    ['a count', /\bcounts?\b/i],
    ['a number', /\d/],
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
    const hints = Object.entries(LETTER_COPY).filter(([key]) => key.endsWith('Hint'));
    expect(hints.length).toBeGreaterThan(0);
    for (const [key, text] of hints) {
      expect({ key, text }).toEqual({ key, text: expect.not.stringMatching(/\b(tap|press|swipe|click|double)/i) });
    }
  });

  it('has its own line for every failed save', () => {
    const failures = [
      LETTER_COPY.failedRetry,
      LETTER_COPY.failedTooShort,
      LETTER_COPY.failedAddressee,
      LETTER_COPY.failedAccount,
      LETTER_COPY.failedRecording,
      LETTER_COPY.failedRecordingAddressee,
    ];
    expect(new Set(failures).size).toBe(failures.length);
  });
});

describe('LETTER_KIND_LABELS', () => {
  it('names all five kinds, a letter to oneself in the first person', () => {
    expect(LETTER_KIND_LABELS).toEqual({
      to_part: 'To one of my parts',
      from_part: 'From one of my parts',
      to_person: 'To someone in my life',
      to_self_past: 'To my past self',
      to_self_future: 'To my future self',
    });
  });
});

describe('LETTER_LABELS', () => {
  it('builds each line around its value', () => {
    expect(LETTER_LABELS.to('The Critic')).toBe('To The Critic');
    expect(LETTER_LABELS.from('The Critic')).toBe('From The Critic');
    expect(LETTER_LABELS.tag('To Maya')).toBe('Unsent letter · To Maya');
    expect(LETTER_LABELS.card('To Maya', 'Thursday')).toBe('Unsent letter, To Maya, from Thursday');
    expect(LETTER_LABELS.row('To Maya', 'Thursday')).toBe('To Maya, Thursday');
    expect(LETTER_LABELS.writeTo('Maya')).toBe('Write a letter to Maya');
  });
});
