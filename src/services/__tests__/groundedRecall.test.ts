import {
  RECALL_CANDIDATE_KINDS,
  RECALL_COOLDOWN_MS,
  RECALL_MAX_EVIDENCE,
  RECALL_MIN_ENTRY_EVIDENCE,
  RECALL_MIN_TERM_COVERAGE,
  RECALL_MIN_TERM_LENGTH,
  type RecallCandidate,
  checkRecallCooldown,
  groundRecall,
  isCompletedEntryCandidate,
  isRecallCandidate,
  minimumTermMatches,
  questionTerms,
  scoreCandidate,
  selectRecallEvidence,
} from '../groundedRecall';
import { STATUS_TO_STATE } from '../../data/pipelineUtils';

const NOW = 1_800_000_000_000;

const entry = (id: string, text: string, status = 'enriched'): RecallCandidate => ({
  kind: 'entry',
  id,
  text,
  status,
});

const part = (id: string, text: string): RecallCandidate => ({ kind: 'part', id, text });
const person = (id: string, text: string): RecallCandidate => ({ kind: 'person', id, text });
const situation = (id: string, text: string): RecallCandidate => ({
  kind: 'situation',
  id,
  text,
});

describe('thresholds', () => {
  it('are exported named constants with sane values', () => {
    expect(RECALL_MIN_ENTRY_EVIDENCE).toBeGreaterThanOrEqual(1);
    expect(RECALL_MAX_EVIDENCE).toBeGreaterThanOrEqual(RECALL_MIN_ENTRY_EVIDENCE);
    expect(RECALL_COOLDOWN_MS).toBeGreaterThan(0);
    expect(RECALL_MIN_TERM_LENGTH).toBeGreaterThanOrEqual(1);
    expect(RECALL_MIN_TERM_COVERAGE).toBeGreaterThan(0);
    expect(RECALL_MIN_TERM_COVERAGE).toBeLessThanOrEqual(1);
    expect(RECALL_CANDIDATE_KINDS).toEqual(['entry', 'part', 'person', 'situation']);
  });
});

describe('questionTerms', () => {
  it('lowercases, splits on punctuation, drops stopwords and short tokens, and dedupes', () => {
    expect(questionTerms('What did I say about my Mother, my mother and work?')).toEqual([
      'mother',
      'work',
    ]);
  });

  it('keeps non-ASCII letters and digits', () => {
    expect(questionTerms('Café 2024 über')).toEqual(['café', '2024', 'über']);
  });

  it('returns nothing for a question that is all stopwords', () => {
    expect(questionTerms('what is it that you are?')).toEqual([]);
  });

  it('drops the framing verbs and time words of a recall question', () => {
    expect(questionTerms('How do I feel about my sister?')).toEqual(['sister']);
    expect(
      questionTerms('What did I really think, talk, mention or remember this week and year today?'),
    ).toEqual([]);
  });
});

describe('minimumTermMatches', () => {
  it('needs at least one match, and a share of longer questions', () => {
    expect(minimumTermMatches(0)).toBe(1);
    expect(minimumTermMatches(1)).toBe(1);
    expect(minimumTermMatches(2)).toBe(1);
    expect(minimumTermMatches(3)).toBe(2);
    expect(minimumTermMatches(4)).toBe(2);
  });
});

describe('scoreCandidate', () => {
  it('counts distinct question terms present in the candidate text', () => {
    expect(scoreCandidate(['mother', 'work'], entry('e1', 'Work was hard. Mother called.'))).toBe(2);
    expect(scoreCandidate(['mother', 'work'], entry('e1', 'mothers working'))).toBe(0);
  });
});

describe('isCompletedEntryCandidate', () => {
  it('admits only entries whose status is the completed one', () => {
    expect(isCompletedEntryCandidate(entry('e1', 'x'))).toBe(true);
    expect(isCompletedEntryCandidate(entry('e1', 'x', 'cleaning'))).toBe(false);
    expect(isCompletedEntryCandidate(entry('e1', 'x', 'received'))).toBe(false);
    expect(isCompletedEntryCandidate(entry('e1', 'x', 'failed'))).toBe(false);
    expect(isCompletedEntryCandidate(entry('e1', 'x', 'pending'))).toBe(false);
    expect(isCompletedEntryCandidate(entry('e1', 'x', 'constructor'))).toBe(false);
  });

  it('agrees with the pipeline on every status it knows', () => {
    for (const [status, state] of Object.entries(STATUS_TO_STATE)) {
      expect(isCompletedEntryCandidate(entry('e1', 'x', status))).toBe(state === 'done');
    }
  });

  it('is false for derived evidence kinds, which carry no take status', () => {
    expect(isCompletedEntryCandidate(part('p1', 'x'))).toBe(false);
  });

  it('prefers the live status over a stored status that lags a re-run', () => {
    const base = { kind: 'entry', id: 'e1', text: 'x' } as const;
    expect(isCompletedEntryCandidate({ ...base, status: 'enriched', liveStatus: 'cleaning' })).toBe(
      false,
    );
    expect(isCompletedEntryCandidate({ ...base, status: 'cleaning', liveStatus: 'enriched' })).toBe(
      true,
    );
  });
});

describe('isRecallCandidate', () => {
  it('accepts every well-formed kind', () => {
    expect(isRecallCandidate(entry('e1', 'x'))).toBe(true);
    expect(isRecallCandidate({ ...entry('e1', 'x'), liveStatus: 'enriched' })).toBe(true);
    expect(isRecallCandidate(part('p1', 'x'))).toBe(true);
    expect(isRecallCandidate(person('m1', 'x'))).toBe(true);
    expect(isRecallCandidate(situation('s1', 'x'))).toBe(true);
  });

  it('rejects malformed shapes and unknown kinds', () => {
    for (const value of [
      null,
      undefined,
      'entry',
      42,
      { kind: 'bogus', id: 'x', text: 'sister' },
      { kind: 7, id: 'x', text: 'sister' },
      { kind: 'part', id: 7, text: 'sister' },
      { kind: 'part', id: 'x' },
      { kind: 'entry', id: 'x', text: 'sister' },
      { kind: 'entry', id: 'x', text: 'sister', status: 'enriched', liveStatus: 3 },
    ]) {
      expect(isRecallCandidate(value)).toBe(false);
    }
  });
});

describe('checkRecallCooldown', () => {
  it('allows a first ask', () => {
    expect(checkRecallCooldown({ now: NOW, lastAskedAt: null })).toEqual({ ok: true });
  });

  it('refuses inside the window and says how long remains', () => {
    expect(checkRecallCooldown({ now: NOW + 1_000, lastAskedAt: NOW })).toEqual({
      ok: false,
      error: 'cooldown',
      retryAfterMs: RECALL_COOLDOWN_MS - 1_000,
    });
  });

  it('refuses at elapsed zero with the full window', () => {
    expect(checkRecallCooldown({ now: NOW, lastAskedAt: NOW })).toEqual({
      ok: false,
      error: 'cooldown',
      retryAfterMs: RECALL_COOLDOWN_MS,
    });
  });

  it('allows exactly at the window edge and after it', () => {
    expect(checkRecallCooldown({ now: NOW + RECALL_COOLDOWN_MS, lastAskedAt: NOW })).toEqual({
      ok: true,
    });
    expect(checkRecallCooldown({ now: NOW + RECALL_COOLDOWN_MS + 1, lastAskedAt: NOW })).toEqual({
      ok: true,
    });
  });

  it('allows when the clock moved backwards rather than locking the user out', () => {
    expect(checkRecallCooldown({ now: NOW - 5_000, lastAskedAt: NOW })).toEqual({ ok: true });
  });

  it('rejects a non-finite clock reading', () => {
    expect(checkRecallCooldown({ now: Number.NaN, lastAskedAt: null })).toEqual({
      ok: false,
      error: 'invalid_clock',
    });
    expect(checkRecallCooldown({ now: NOW, lastAskedAt: Number.POSITIVE_INFINITY })).toEqual({
      ok: false,
      error: 'invalid_clock',
    });
  });
});

describe('selectRecallEvidence', () => {
  it('returns an error for an empty or whitespace question', () => {
    expect(selectRecallEvidence({ question: '', candidates: [] })).toEqual({
      ok: false,
      error: 'empty_question',
    });
    expect(selectRecallEvidence({ question: '  \n\t ', candidates: [] })).toEqual({
      ok: false,
      error: 'empty_question',
    });
  });

  it('returns thin with an empty cite list when evidence is thin', () => {
    const result = selectRecallEvidence({
      question: 'How do I feel about my sister?',
      candidates: [entry('e1', 'My sister visited.'), entry('e2', 'Nothing relevant.')],
    });
    expect(result).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('returns thin when entries share only the framing of the question', () => {
    const result = selectRecallEvidence({
      question: 'How do I feel about my sister?',
      candidates: [entry('e1', 'I feel tired'), entry('e2', 'I feel fine')],
    });
    expect(result).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('does not count a candidate that covers too few of the question terms', () => {
    const result = selectRecallEvidence({
      question: 'sister work mom',
      candidates: [
        entry('e1', 'sister and work'),
        entry('e2', 'just work'),
        entry('e3', 'mom only'),
        person('m1', 'mom'),
      ],
    });
    expect(result).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('returns thin when nothing matches at all', () => {
    expect(
      selectRecallEvidence({ question: 'the and of', candidates: [entry('e1', 'the and of')] }),
    ).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('never lets parts, people or situations alone carry the answer', () => {
    const result = selectRecallEvidence({
      question: 'sister',
      candidates: [
        entry('e1', 'my sister'),
        person('m1', 'Sister'),
        part('p1', 'sister protector'),
        situation('s1', 'sister visit'),
      ],
    });
    expect(result).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('ignores live or partial takes even when they match strongly', () => {
    const result = selectRecallEvidence({
      question: 'sister',
      candidates: [
        entry('e1', 'sister'),
        entry('e2', 'sister sister', 'cleaning'),
        entry('e3', 'sister', 'received'),
        entry('e4', 'sister', 'failed'),
      ],
    });
    expect(result).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('returns enough with cite ids drawn only from real candidates, ordered by score then id', () => {
    const candidates = [
      entry('e-b', 'Sister called about work.'),
      entry('e-a', 'My sister.'),
      entry('e-c', 'Work and my sister and mom.'),
      person('m1', 'Sister'),
      entry('e-live', 'sister work', 'analyzing'),
      entry('e-none', 'Gardening today.'),
    ];
    const result = selectRecallEvidence({ question: 'My sister and work?', candidates });
    expect(result).toEqual({
      ok: true,
      verdict: 'enough',
      evidence: [
        { id: 'e-b', kind: 'entry', score: 2 },
        { id: 'e-c', kind: 'entry', score: 2 },
        { id: 'e-a', kind: 'entry', score: 1 },
        { id: 'm1', kind: 'person', score: 1 },
      ],
      citeIds: ['e-b', 'e-c', 'e-a', 'm1'],
    });
    if (!result.ok) throw new Error('unreachable');
    const inputIds = new Set(candidates.map((c) => c.id));
    expect(result.citeIds.length).toBeGreaterThan(0);
    for (const id of result.citeIds) expect(inputIds.has(id)).toBe(true);
    expect(result.citeIds).not.toContain('e-live');
  });

  it('breaks ties by id with a plain code-unit comparison, independent of input order', () => {
    const forward = [entry('b', 'sister'), entry('a', 'sister'), entry('B', 'sister')];
    const a = selectRecallEvidence({ question: 'sister', candidates: forward });
    const b = selectRecallEvidence({ question: 'sister', candidates: [...forward].reverse() });
    expect(a).toEqual(b);
    if (!a.ok) throw new Error('unreachable');
    expect(a.citeIds).toEqual(['B', 'a', 'b']);
  });

  it('dedupes candidates by id, first occurrence winning', () => {
    const result = selectRecallEvidence({
      question: 'sister',
      candidates: [
        entry('e1', 'sister'),
        entry('e1', 'sister again', 'cleaning'),
        entry('e2', 'sister'),
        entry('e2', 'sister'),
      ],
    });
    expect(result).toEqual({
      ok: true,
      verdict: 'enough',
      evidence: [
        { id: 'e1', kind: 'entry', score: 1 },
        { id: 'e2', kind: 'entry', score: 1 },
      ],
      citeIds: ['e1', 'e2'],
    });
  });

  it('drops a duplicate id whose first occurrence is a live take, rather than guessing', () => {
    const result = selectRecallEvidence({
      question: 'sister',
      candidates: [entry('e1', 'sister', 'cleaning'), entry('e1', 'sister'), entry('e2', 'sister')],
    });
    expect(result).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('skips candidates with a blank id instead of citing them', () => {
    const result = selectRecallEvidence({
      question: 'sister',
      candidates: [entry('', 'sister'), entry('  ', 'sister'), entry('e1', 'sister')],
    });
    expect(result).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('keeps the entries the verdict rests on when derived records outscore them', () => {
    const people = Array.from({ length: RECALL_MAX_EVIDENCE }, (_, i) =>
      person(`p${i}`, 'sister work mom'),
    );
    const entries = [entry('e1', 'sister and work'), entry('e2', 'mom at work')];
    const result = selectRecallEvidence({
      question: 'sister work mom',
      candidates: [...people, ...entries],
    });
    if (!result.ok || result.verdict !== 'enough') throw new Error('expected enough');
    expect(result.evidence).toHaveLength(RECALL_MAX_EVIDENCE);
    const citedEntries = result.evidence.filter((item) => item.kind === 'entry');
    expect(citedEntries).toHaveLength(RECALL_MIN_ENTRY_EVIDENCE);
    expect(result.citeIds).toEqual([
      ...people.slice(0, RECALL_MAX_EVIDENCE - RECALL_MIN_ENTRY_EVIDENCE).map((c) => c.id),
      'e1',
      'e2',
    ]);
  });

  it('drops malformed candidates and unknown kinds instead of citing or throwing', () => {
    const candidates = [
      null,
      { kind: 'bogus', id: 'x', text: 'sister' },
      { kind: 'entry', id: 'e0', text: undefined, status: 'enriched' },
      { kind: 'entry', id: 5, text: 'sister', status: 'enriched' },
      entry('e1', 'sister'),
      entry('e2', 'sister'),
    ] as unknown as readonly RecallCandidate[];
    const result = selectRecallEvidence({ question: 'sister', candidates });
    expect(result).toEqual({
      ok: true,
      verdict: 'enough',
      evidence: [
        { id: 'e1', kind: 'entry', score: 1 },
        { id: 'e2', kind: 'entry', score: 1 },
      ],
      citeIds: ['e1', 'e2'],
    });
  });

  it('treats a non-array candidate list as empty', () => {
    const result = selectRecallEvidence({
      question: 'sister',
      candidates: null as unknown as readonly RecallCandidate[],
    });
    expect(result).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });

  it('returns an error for a question that is not a string', () => {
    expect(
      selectRecallEvidence({ question: null as unknown as string, candidates: [] }),
    ).toEqual({ ok: false, error: 'empty_question' });
  });

  it('caps the evidence set at the maximum', () => {
    const many = Array.from({ length: RECALL_MAX_EVIDENCE + 3 }, (_, i) =>
      entry(`e${String(i).padStart(2, '0')}`, 'sister'),
    );
    const result = selectRecallEvidence({ question: 'sister', candidates: many });
    if (!result.ok || result.verdict !== 'enough') throw new Error('expected enough');
    expect(result.evidence).toHaveLength(RECALL_MAX_EVIDENCE);
    expect(result.citeIds).toEqual(many.slice(0, RECALL_MAX_EVIDENCE).map((c) => c.id));
  });

  it('does not mutate its inputs', () => {
    const candidates = Object.freeze([
      Object.freeze(entry('b', 'sister')),
      Object.freeze(entry('a', 'sister')),
    ]) as readonly RecallCandidate[];
    const input = Object.freeze({ question: 'sister', candidates });
    expect(() => selectRecallEvidence(input)).not.toThrow();
    expect(candidates.map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('groundRecall', () => {
  const enoughCandidates = [entry('e1', 'sister'), entry('e2', 'sister')];

  it('checks the question before the clock', () => {
    expect(
      groundRecall({ question: ' ', candidates: enoughCandidates, now: NOW, lastAskedAt: NOW }),
    ).toEqual({ ok: false, error: 'empty_question' });
    expect(
      groundRecall({
        question: undefined as unknown as string,
        candidates: enoughCandidates,
        now: NOW,
        lastAskedAt: NOW,
      }),
    ).toEqual({ ok: false, error: 'empty_question' });
  });

  it('refuses while cooling down, without selecting evidence', () => {
    expect(
      groundRecall({ question: 'sister', candidates: enoughCandidates, now: NOW, lastAskedAt: NOW }),
    ).toEqual({ ok: false, error: 'cooldown', retryAfterMs: RECALL_COOLDOWN_MS });
  });

  it('refuses a broken clock', () => {
    expect(
      groundRecall({
        question: 'sister',
        candidates: enoughCandidates,
        now: Number.NaN,
        lastAskedAt: null,
      }),
    ).toEqual({ ok: false, error: 'invalid_clock' });
  });

  it('passes through the evidence verdict once the gates are clear', () => {
    expect(
      groundRecall({ question: 'sister', candidates: enoughCandidates, now: NOW, lastAskedAt: null }),
    ).toEqual({
      ok: true,
      verdict: 'enough',
      evidence: [
        { id: 'e1', kind: 'entry', score: 1 },
        { id: 'e2', kind: 'entry', score: 1 },
      ],
      citeIds: ['e1', 'e2'],
    });
    expect(
      groundRecall({
        question: 'sister',
        candidates: [entry('e1', 'sister')],
        now: NOW,
        lastAskedAt: NOW - RECALL_COOLDOWN_MS,
      }),
    ).toEqual({ ok: true, verdict: 'thin', evidence: [], citeIds: [] });
  });
});
