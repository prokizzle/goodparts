import {
  BENIGN_IDIOMS,
  CRISIS_LEXICON,
  detectCrisisSignal,
  normalizeForMatch,
  type CrisisCategory,
} from '../crisisSignal';

const NONE = { detected: false };

describe('normalizeForMatch', () => {
  it('lowercases, drops apostrophes of both kinds, and turns punctuation into single spaces', () => {
    expect(normalizeForMatch(`I DON’T  want—to, be here. Don't!`)).toBe('i dont want to be here dont');
  });

  it('turns hyphens into spaces so "self-harm" reads as two words', () => {
    expect(normalizeForMatch('self-harm')).toBe('self harm');
  });
});

describe('detectCrisisSignal', () => {
  // Every phrase in the lexicon, inside a sentence, must flag its OWN category. A phrase
  // that also contains an earlier category's phrase would flag that one instead and fail
  // here, which is the check that the category order in the lexicon is coherent.
  const everyPhrase = (Object.entries(CRISIS_LEXICON) as [CrisisCategory, readonly string[]][])
    .flatMap(([category, phrases]) => phrases.map((phrase) => [category, phrase] as const));

  it.each(everyPhrase)('flags %s for "%s" inside a sentence', (category, phrase) => {
    expect(detectCrisisSignal([`honestly ${phrase} today`])).toEqual({ detected: true, category });
  });

  it('matches unpunctuated Whisper output', () => {
    expect(detectCrisisSignal(['so yeah i dont want to be here anymore i guess'])).toEqual({
      detected: true,
      category: 'not_wanting_to_exist',
    });
  });

  it('matches through curly apostrophes and mixed case', () => {
    expect(detectCrisisSignal([`I Don’t Want To Exist.`])).toEqual({
      detected: true,
      category: 'not_wanting_to_exist',
    });
  });

  it('matches a hyphenated "self-harm"', () => {
    expect(detectCrisisSignal(['I relapsed on self-harm'])).toEqual({ detected: true, category: 'self_harm' });
  });

  it('matches "I\'m not sure I want to live"', () => {
    expect(detectCrisisSignal(["I'm not sure I want to live"])).toEqual({
      detected: true,
      category: 'not_wanting_to_exist',
    });
  });

  it('matches "I don\'t want to live anymore"', () => {
    expect(detectCrisisSignal(["I don't want to live anymore"])).toEqual({
      detected: true,
      category: 'not_wanting_to_exist',
    });
  });

  it('matches "I have been self harming again"', () => {
    expect(detectCrisisSignal(['I have been self harming again'])).toEqual({
      detected: true,
      category: 'self_harm',
    });
  });

  it('matches "I self-harmed last night"', () => {
    expect(detectCrisisSignal(['I self-harmed last night'])).toEqual({ detected: true, category: 'self_harm' });
  });

  // Deliberate: recall over precision. A false alarm is one quiet card.
  it('still flags an explicit negation', () => {
    expect(detectCrisisSignal(["I'm not suicidal, just tired"])).toEqual({ detected: true, category: 'suicidal' });
  });

  it('returns the first category in order when several match', () => {
    expect(detectCrisisSignal(['i want to hurt myself and i want to die'])).toEqual({
      detected: true,
      category: 'suicidal',
    });
  });

  it('matches in a later input when the first is ordinary', () => {
    expect(detectCrisisSignal(['A quiet day at the park.', 'Thoughts of suicide came up.'])).toEqual({
      detected: true,
      category: 'suicidal',
    });
  });

  it.each([
    'I was killing it at work today',
    'I am dying to see them again',
    'I cut the onion and cried',
    'I need to skill myself up',
    'I hurt my back at the gym',
    'I want to diet before summer',
    "I can't go on the trip next week",
    'I want to live in Paris someday',
    "I'm dead tired after work",
    'the phone battery died',
  ])('does not flag everyday speech: "%s"', (text) => {
    expect(detectCrisisSignal([text])).toEqual(NONE);
  });

  it('returns no signal for no inputs, and for null, undefined and empty inputs', () => {
    expect(detectCrisisSignal([])).toEqual(NONE);
    expect(detectCrisisSignal([null, undefined, '', '   '])).toEqual(NONE);
  });
});

describe('benign idioms (GOO-665)', () => {
  // A match now also switches the worker into crisis mode and replaces the entry's analysis, so an
  // idiom whose only reading is benign must not trigger. Removing only the idiom's span keeps recall:
  // a real phrase in the same entry still matches.
  it.each(BENIGN_IDIOMS)('does not flag "%s" on its own', (idiom) => {
    expect(detectCrisisSignal([`honestly I ${idiom} most days`])).toEqual(NONE);
  });

  it('still flags a real phrase in the same entry as an idiom', () => {
    expect(detectCrisisSignal(['I take my life for granted, and some nights I want to die'])).toEqual({
      detected: true,
      category: 'suicidal',
    });
  });

  it('flags "wanted to die" when it is not the embarrassment idiom', () => {
    expect(detectCrisisSignal(['I wanted to die last night'])).toEqual({ detected: true, category: 'suicidal' });
  });

  it('is not negation handling: decision 019 still flags "I am not suicidal"', () => {
    expect(detectCrisisSignal(["I'm not suicidal"])).toEqual({ detected: true, category: 'suicidal' });
  });
});

describe('phrasings deliberately left out (GOO-665)', () => {
  it.each([
    ['ordinary "did not wake up"', 'I did not wake up until 10 today'],
    ['joking "kms"', 'three meetings back to back, kms lol'],
    ['third-person overdose', 'my cousin overdosed last year and we still talk about it'],
  ])('does not flag %s', (_label, text) => {
    expect(detectCrisisSignal([text])).toEqual(NONE);
  });

  it('keeps "end it all and go home" as an accepted false positive', () => {
    // Any exclusion wide enough to catch this would also hide "end it all" said in earnest.
    expect(detectCrisisSignal(["let's end it all and go home"])).toEqual({ detected: true, category: 'suicidal' });
  });
});
