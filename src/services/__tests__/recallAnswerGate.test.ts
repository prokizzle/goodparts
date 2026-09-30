import {
  type RecallCandidate,
  type RecallSelection,
  selectRecallEvidence,
} from '../groundedRecall';
import {
  type RecallRosterItem,
  gateRecallAnswer,
  parseRecallAnswer,
} from '../recallAnswerGate';

// GOO-789: an answer is shown only when every claim it cites is evidence recall selected, and it
// names no part or person the evidence does not hold. Anything else rejects the whole answer.

const entry = (id: string, text: string, status = 'enriched'): RecallCandidate => ({
  kind: 'entry',
  id,
  text,
  status,
});

const part = (id: string, text: string): RecallCandidate => ({ kind: 'part', id, text });

function select(question: string, candidates: readonly RecallCandidate[]): RecallSelection {
  const selection = selectRecallEvidence({ question, candidates });
  if (!selection.ok) throw new Error('fixture question must be usable');
  return selection;
}

/** Two matching entries and the Planner: enough evidence to answer about work. */
const ENOUGH = select('work deadlines', [
  entry('e1', 'work deadlines again'),
  entry('e2', 'the work deadlines piled up'),
  part('p1', 'The Planner keeps work deadlines'),
]);

const THIN = select('work deadlines', [entry('e1', 'work deadlines again')]);

const ROSTER: readonly RecallRosterItem[] = [
  { id: 'p1', kind: 'part', name: 'The Planner' },
  { id: 'p2', kind: 'part', name: 'The Critic' },
  { id: 'x1', kind: 'person', name: 'Maya' },
];

describe('parseRecallAnswer', () => {
  it('reads text and cite ids from a well-formed answer, copying the array', () => {
    const citeIds = ['e1'];
    const parsed = parseRecallAnswer({ text: 'You wrote about deadlines.', citeIds });
    expect(parsed).toEqual({ text: 'You wrote about deadlines.', citeIds: ['e1'] });
    expect(parsed?.citeIds).not.toBe(citeIds);
  });

  it.each([
    ['null', null],
    ['a string', 'You wrote about deadlines.'],
    ['a number', 42],
    ['no text', { citeIds: ['e1'] }],
    ['non-string text', { text: 7, citeIds: ['e1'] }],
    ['blank text', { text: '   ', citeIds: ['e1'] }],
    ['no cite ids', { text: 'An answer.' }],
    ['cite ids that are not an array', { text: 'An answer.', citeIds: 'e1' }],
    ['a cite id that is not a string', { text: 'An answer.', citeIds: ['e1', 2] }],
  ])('returns null for %s', (_label, value) => {
    expect(parseRecallAnswer(value)).toBeNull();
  });
});

describe('gateRecallAnswer', () => {
  it('passes an answer that cites only selected evidence', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'The Planner showed up around deadlines.', citeIds: ['e1', 'p1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: true, text: 'The Planner showed up around deadlines.', citeIds: ['e1', 'p1'] });
  });

  it('refuses a thin selection even when the answer is well formed', () => {
    expect(
      gateRecallAnswer({
        selection: THIN,
        answer: { text: 'You wrote about deadlines.', citeIds: ['e1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: false, reason: 'thin' });
  });

  it.each([null, undefined, { text: '' }, { text: 'An answer.', citeIds: [1] }])(
    'rejects a malformed answer (%p)',
    (answer) => {
      expect(gateRecallAnswer({ selection: ENOUGH, answer, roster: ROSTER })).toEqual({
        ok: false,
        reason: 'malformed',
      });
    },
  );

  it('rejects an answer that cites nothing', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'You seem stressed.', citeIds: [] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: false, reason: 'uncited' });
  });

  it('rejects the whole answer when one cite is foreign, even beside valid cites', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'You wrote about deadlines.', citeIds: ['e1', 'made-up', 'e2'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: false, reason: 'foreign_cite' });
  });

  it('rejects an answer that names a part the evidence does not hold', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'The Critic was loud about deadlines.', citeIds: ['e1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: false, reason: 'unlisted_mention' });
  });

  it('rejects an answer that names a person the evidence does not hold, in any case', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'You talked with MAYA about deadlines.', citeIds: ['e1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: false, reason: 'unlisted_mention' });
  });

  it('matches a name without its leading "The"', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'Critic energy came up.', citeIds: ['e1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: false, reason: 'unlisted_mention' });
  });

  it('matches names as whole words only', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'You were critical of the deadlines, and Mayan ruins came up.', citeIds: ['e1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: true, text: 'You were critical of the deadlines, and Mayan ruins came up.', citeIds: ['e1'] });
  });

  it('passes a name the evidence holds, and does not read it as a shorter unlisted name', () => {
    const roster: readonly RecallRosterItem[] = [
      { id: 'p1', kind: 'part', name: 'The Inner Planner' },
      { id: 'p9', kind: 'part', name: 'Planner' },
    ];
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'The Inner Planner kept the deadlines.', citeIds: ['e2'] },
        roster,
      }),
    ).toEqual({ ok: true, text: 'The Inner Planner kept the deadlines.', citeIds: ['e2'] });
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'The Inner Planner met the Planner.', citeIds: ['e2'] },
        roster,
      }),
    ).toEqual({ ok: false, reason: 'unlisted_mention' });
  });

  // Decision 031: an exile is withheld in the output too. A cited entry that names it does not make
  // it held, and neither does its id in the evidence.
  it('refuses an answer naming a withheld part, even when a cited entry names it', () => {
    const roster: readonly RecallRosterItem[] = [
      ...ROSTER,
      { id: 'p1', kind: 'part', name: 'Little One', withheld: true },
    ];
    const entryTexts = { e1: 'work deadlines again, and Little One came up', e2: 'the work deadlines piled up' };
    for (const text of ['Little One showed up around the deadlines.', 'The little ones were there.']) {
      expect(
        gateRecallAnswer({ selection: ENOUGH, answer: { text, citeIds: ['e1', 'e2', 'p1'] }, roster, entryTexts }),
      ).toEqual({ ok: false, reason: 'unlisted_mention' });
    }
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'The deadlines came up again.', citeIds: ['e1', 'e2'] },
        roster,
        entryTexts,
      }),
    ).toEqual({ ok: true, text: 'The deadlines came up again.', citeIds: ['e1', 'e2'] });
  });

  it('ignores a roster name with no words in it', () => {
    const roster: readonly RecallRosterItem[] = [
      { id: 'z1', kind: 'situation', name: ' — ' },
      { id: 'z2', kind: 'part', name: 'The' },
    ];
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'The deadlines — again.', citeIds: ['e1'] },
        roster,
      }),
    ).toEqual({ ok: true, text: 'The deadlines — again.', citeIds: ['e1'] });
  });

  it.each([
    ['a plural', 'Your Planners took over.'],
    ['a possessive written without an apostrophe', 'Your Critics voice was loud.'],
    ['an "es" ending', 'The Coaches gathered.'],
  ])('rejects an unlisted name with %s', (_label, text) => {
    const roster: readonly RecallRosterItem[] = [
      { id: 'p2', kind: 'part', name: 'The Planner' },
      { id: 'p3', kind: 'part', name: 'The Critic' },
      { id: 'p4', kind: 'part', name: 'The Coach' },
    ];
    expect(gateRecallAnswer({ selection: ENOUGH, answer: { text, citeIds: ['e1'] }, roster })).toEqual({
      ok: false,
      reason: 'unlisted_mention',
    });
  });

  it('accepts a held name with a plural ending', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'Your Planners kept the deadlines.', citeIds: ['e1', 'p1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: true, text: 'Your Planners kept the deadlines.', citeIds: ['e1', 'p1'] });
  });

  it('matches a name in NFC and NFD alike', () => {
    const roster: readonly RecallRosterItem[] = [{ id: 'x9', kind: 'person', name: 'Zo\u00eb' }];
    for (const text of ['You saw Zo\u00eb.', 'You saw Zoe\u0308.', 'Zo\u00ebs plans came up.']) {
      expect(gateRecallAnswer({ selection: ENOUGH, answer: { text, citeIds: ['e1'] }, roster })).toEqual({
        ok: false,
        reason: 'unlisted_mention',
      });
    }
  });

  it('rejects a part the model invents that is not on the roster', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'Your Exile part was there.', citeIds: ['e1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: false, reason: 'unlisted_mention' });
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'Your Planner part took over.', citeIds: ['e1'] },
        roster: [],
      }),
    ).toEqual({ ok: false, reason: 'unlisted_mention' });
  });

  it('accepts "<Name> part" for a held part, and "part" in ordinary phrasing', () => {
    for (const text of [
      'Your Planner part kept the deadlines.',
      'The part of you that plans showed up.',
      'Every part of the week was deadlines.',
      'The hardest part was the deadlines.',
    ]) {
      expect(
        gateRecallAnswer({ selection: ENOUGH, answer: { text, citeIds: ['e1', 'p1'] }, roster: ROSTER }),
      ).toEqual({ ok: true, text, citeIds: ['e1', 'p1'] });
    }
  });

  it('rejects an answer that cites only derived records', () => {
    expect(
      gateRecallAnswer({
        selection: ENOUGH,
        answer: { text: 'The Planner spoke.', citeIds: ['p1'] },
        roster: ROSTER,
      }),
    ).toEqual({ ok: false, reason: 'no_entry_cite' });
  });

  it('accepts a roster name that a cited entry mentions, and only a cited one', () => {
    const selection = select('work deadlines', [
      entry('e1', 'work deadlines, talked with Maya'),
      entry('e2', 'the work deadlines piled up'),
    ]);
    const entryTexts = { e1: 'work deadlines, talked with Maya', e2: 'the work deadlines piled up' };
    const text = 'You talked with Maya about deadlines.';
    expect(
      gateRecallAnswer({ selection, answer: { text, citeIds: ['e1'] }, roster: ROSTER, entryTexts }),
    ).toEqual({ ok: true, text, citeIds: ['e1'] });
    expect(
      gateRecallAnswer({ selection, answer: { text, citeIds: ['e2'] }, roster: ROSTER, entryTexts }),
    ).toEqual({ ok: false, reason: 'unlisted_mention' });
    expect(gateRecallAnswer({ selection, answer: { text, citeIds: ['e1'] }, roster: ROSTER })).toEqual({
      ok: false,
      reason: 'unlisted_mention',
    });
  });

  it('dedupes cite ids in first-seen order and does not mutate its inputs', () => {
    const answer = Object.freeze({
      text: 'Deadlines again.',
      citeIds: Object.freeze(['e2', 'e1', 'e2', 'p1', 'e1']),
    });
    const roster = Object.freeze([...ROSTER]);
    const verdict = gateRecallAnswer({ selection: ENOUGH, answer, roster });
    expect(verdict).toEqual({ ok: true, text: 'Deadlines again.', citeIds: ['e2', 'e1', 'p1'] });
    expect(answer.citeIds).toEqual(['e2', 'e1', 'e2', 'p1', 'e1']);
  });
});
