import {
  entrySubject,
  insightSubject,
  mentionSubject,
  partSubject,
  promptTargetSubject,
  reflectSubjectAccessibilityLabel,
  reflectSubjectPresentation,
  reflectSubjectRef,
  selectedPhraseFromRange,
  trailheadSubject,
} from '../reflectSubject';
import type { Insight, JournalEntry, Mention, Part } from '../model';

const insight: Insight = {
  id: 'i1',
  type: 'pattern',
  title: 'You soften after you name it',
  body: 'Three entries this week ended calmer than they started.',
  priority: 1,
  accentColor: '#c4956a',
  isRead: false,
  evidence: [],
  parts: [],
};

const part: Part = {
  id: 'p1',
  name: 'The Caretaker',
  canonicalName: 'the-caretaker',
  roleCategory: 'MANAGER',
  frequency: 4,
  color: '#3f5038',
};

const mention: Mention = { id: 'm1', name: 'Dana', type: 'person' };

const entry: JournalEntry = {
  id: 'e1',
  transcript: 'I kept checking my phone all evening.',
  status: 'enriched',
  partsCount: 1,
};

describe('reflectSubjectPresentation', () => {
  it('uses the insight type as the eyebrow and carries its accent colour', () => {
    expect(reflectSubjectPresentation(insightSubject(insight))).toEqual({
      eyebrow: 'PATTERN',
      heading: 'You soften after you name it',
      body: 'Three entries this week ended calmer than they started.',
      accentColor: '#c4956a',
    });
  });

  it('leaves the accent colour undefined when the insight has none', () => {
    const { accentColor } = reflectSubjectPresentation(
      insightSubject({ ...insight, accentColor: undefined }),
    );
    expect(accentColor).toBeUndefined();
  });

  it('names a part without framing it as a problem', () => {
    expect(reflectSubjectPresentation(partSubject({ ...part, summary: 'Keeps everyone fed.' }))).toEqual({
      eyebrow: 'PART',
      heading: 'The Caretaker',
      body: 'Keeps everyone fed.',
    });
  });

  it('gives a part with no summary a null body rather than an empty line', () => {
    expect(reflectSubjectPresentation(partSubject(part)).body).toBeNull();
  });

  it('presents a mention', () => {
    expect(reflectSubjectPresentation(mentionSubject({ ...mention, summary: 'A close friend.' }))).toEqual({
      eyebrow: 'MENTION',
      heading: 'Dana',
      body: 'A close friend.',
    });
  });

  it('gives a mention with no summary a null body', () => {
    expect(reflectSubjectPresentation(mentionSubject(mention)).body).toBeNull();
  });

  it('uses an entry title when it has one', () => {
    expect(reflectSubjectPresentation(entrySubject({ ...entry, title: 'A restless evening' }))).toEqual({
      eyebrow: 'ENTRY',
      heading: 'A restless evening',
      body: 'I kept checking my phone all evening.',
    });
  });

  it('falls back to a stand-in heading for an entry the pipeline has not titled', () => {
    expect(reflectSubjectPresentation(entrySubject(entry)).heading).toBe('This entry');
  });

  it('treats an empty title as untitled rather than rendering a blank heading', () => {
    expect(reflectSubjectPresentation(entrySubject({ ...entry, title: '' })).heading).toBe('This entry');
  });

  it('gives an entry with nothing to excerpt a null body', () => {
    expect(reflectSubjectPresentation(entrySubject({ ...entry, transcript: '   ' })).body).toBeNull();
  });
});

describe('entrySubject', () => {
  it('prefers the analysis summary over the raw transcript', () => {
    const subject = entrySubject({
      ...entry,
      analysis: { summary: 'An evening spent avoiding a hard conversation.' },
    });
    expect(subject).toMatchObject({ excerpt: 'An evening spent avoiding a hard conversation.' });
  });

  it('falls back to the transcript when the analysis summary is blank', () => {
    const subject = entrySubject({ ...entry, analysis: { summary: '   ' } });
    expect(subject).toMatchObject({ excerpt: 'I kept checking my phone all evening.' });
  });

  it('truncates a long excerpt with an ellipsis and no trailing space', () => {
    const subject = entrySubject({ ...entry, transcript: `${'a'.repeat(159)} ${'b'.repeat(40)}` });
    const { excerpt } = subject as { excerpt: string };
    expect(excerpt).toBe(`${'a'.repeat(159)}…`);
  });

  it('leaves an excerpt at the limit untruncated', () => {
    const exact = 'a'.repeat(160);
    const subject = entrySubject({ ...entry, transcript: exact });
    expect(subject).toMatchObject({ excerpt: exact });
  });
});

describe('partSubject', () => {
  it('prefers the cumulative summary over the latest-entry description', () => {
    const subject = partSubject({ ...part, summary: 'Cumulative.', description: 'Latest.' });
    expect(subject).toMatchObject({ summary: 'Cumulative.' });
  });

  it('falls back to the description when there is no summary yet', () => {
    const subject = partSubject({ ...part, description: 'Latest.' });
    expect(subject).toMatchObject({ summary: 'Latest.' });
  });
});

describe('reflectSubjectAccessibilityLabel', () => {
  it('reads the same shape for every kind', () => {
    expect(reflectSubjectAccessibilityLabel(partSubject(part))).toBe('Reflect on The Caretaker');
    expect(reflectSubjectAccessibilityLabel(mentionSubject(mention))).toBe('Reflect on Dana');
    expect(reflectSubjectAccessibilityLabel(insightSubject(insight))).toBe(
      'Reflect on You soften after you name it',
    );
    expect(reflectSubjectAccessibilityLabel(entrySubject(entry))).toBe('Reflect on This entry');
  });
});

describe('reflectSubjectRef', () => {
  it('reduces a subject to the kind and id the server stores', () => {
    expect(reflectSubjectRef(partSubject(part))).toEqual({ kind: 'part', id: 'p1' });
  });

  it('is null for no subject, so a free take sends both columns null', () => {
    expect(reflectSubjectRef(null)).toBeNull();
  });

  it('keeps a trailhead display subject anchored to its supported parent entity', () => {
    const subject = trailheadSubject({ kind: 'entry', id: 'e1' }, '  this   phrase ');
    expect(subject).toEqual({ kind: 'trailhead', parentKind: 'entry', parentId: 'e1', phrase: 'this phrase' });
    expect(reflectSubjectPresentation(subject!)).toEqual({ eyebrow: 'TRAILHEAD', heading: 'this phrase', body: null });
    expect(reflectSubjectAccessibilityLabel(subject!)).toBe('Reflect on “this phrase”');
    expect(reflectSubjectRef(subject)).toEqual({ kind: 'entry', id: 'e1' });
  });

  it('keeps insight trailheads anchored to their insight', () => {
    expect(reflectSubjectRef(trailheadSubject({ kind: 'insight', id: 'i1' }, 'phrase'))).toEqual({
      kind: 'insight',
      id: 'i1',
    });
  });

  it('does not create a trailhead for blank selection text', () => {
    expect(trailheadSubject({ kind: 'entry', id: 'e1' }, ' \n ')).toBeNull();
  });
});

describe('selectedPhraseFromRange', () => {
  it('extracts and normalizes the selected range', () => {
    expect(selectedPhraseFromRange('first\n  selected words\tlast', 6, 22)).toBe('selected words');
  });

  it('uses JavaScript string offsets, including surrogate pairs', () => {
    expect(selectedPhraseFromRange('a 🌱 b', 2, 6)).toBe('🌱 b');
  });

  it.each([
    [-1, 2],
    [2, 2],
    [4, 2],
    [0.5, 2],
    [0, 2.5],
    [0, 99],
  ])('rejects an invalid range %j', (start, end) => {
    expect(selectedPhraseFromRange('text', start, end)).toBeNull();
  });

  it('rejects a range containing only whitespace', () => {
    expect(selectedPhraseFromRange('a   b', 1, 4)).toBeNull();
  });
});

describe('promptTargetSubject (GOO-379)', () => {
  it('carries a part target straight through', () => {
    expect(promptTargetSubject('part', 'p1')).toEqual({ kind: 'part', id: 'p1' });
  });

  // The one place the two vocabularies disagree: the worker detects a `person`, the client
  // stores the entry against a `mention`. Getting this backwards would fail the entry's
  // subject_kind check constraint on submit.
  it('translates the worker’s person into the client’s mention', () => {
    expect(promptTargetSubject('person', 'm1')).toEqual({ kind: 'mention', id: 'm1' });
  });

  it('is null for an untargeted prompt (legacy rows carry a null target_kind)', () => {
    expect(promptTargetSubject(null, 'p1')).toBeNull();
    expect(promptTargetSubject(undefined, 'p1')).toBeNull();
  });

  it('is null when the kind names something with no id — both-or-neither', () => {
    expect(promptTargetSubject('part', null)).toBeNull();
    expect(promptTargetSubject('part', undefined)).toBeNull();
  });

  it('drops a kind it does not model rather than passing it through', () => {
    // A later worker adding a target type must not turn into a rejected submit here.
    expect(promptTargetSubject('insight', 'i1')).toBeNull();
  });

  it('is not fooled by inherited object keys', () => {
    // The kind is server data; a plain-object lookup would answer these off Object.prototype
    // with something truthy and hand it back as a subject kind.
    expect(promptTargetSubject('constructor', 'x')).toBeNull();
    expect(promptTargetSubject('toString', 'x')).toBeNull();
  });
});

// The detail screens hold looser Firestore-shaped types than the model interfaces, so the
// constructors take the minimal shape they read. These pin the fallbacks that shape allows.
describe('constructors accept the looser shapes the detail screens hold (GOO-388)', () => {
  it('names a mention by its canonical name when it has no display name', () => {
    expect(mentionSubject({ id: 'm2', canonicalName: 'dana' })).toMatchObject({ name: 'dana' });
  });

  it('falls back to a stand-in when a mention has neither name', () => {
    expect(mentionSubject({ id: 'm3' })).toMatchObject({ name: 'This mention' });
  });

  it('builds an entry subject with no transcript at all', () => {
    expect(entrySubject({ id: 'e2' })).toEqual({
      kind: 'entry',
      id: 'e2',
      title: null,
      excerpt: '',
    });
  });

  it('builds a part subject with neither summary nor description', () => {
    expect(partSubject({ id: 'p2', name: 'The Critic' })).toEqual({
      kind: 'part',
      id: 'p2',
      name: 'The Critic',
      summary: null,
    });
  });
});
