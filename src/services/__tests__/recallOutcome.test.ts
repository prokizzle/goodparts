import {
  type GroundedRecallResult,
  type RecallCandidate,
  groundRecall,
} from '../groundedRecall';
import { CONSENT_WITHDRAWN_MARKER } from '../consentGate';
import type { RecallRosterItem } from '../recallAnswerGate';
import { type RecallFetch, type RecallOutcome, recallOutcome, recallPreflight } from '../recallOutcome';

// GOO-789: what one ask comes to. A refusal, a failure and an answer are told apart, and nothing
// that went wrong ever reads as an empty answer.

const NOW = 1_800_000_000_000;

const entry = (id: string, text: string, status = 'enriched'): RecallCandidate => ({
  kind: 'entry',
  id,
  text,
  status,
});

const part = (id: string, text: string): RecallCandidate => ({ kind: 'part', id, text });

const CANDIDATES: readonly RecallCandidate[] = [
  entry('e1', 'work deadlines again'),
  entry('e2', 'the work deadlines piled up'),
  entry('e3', 'work deadlines, still recording', 'transcribing'),
  part('p1', 'The Planner keeps work deadlines'),
];

const ROSTER: readonly RecallRosterItem[] = [
  { id: 'p1', kind: 'part', name: 'The Planner' },
  { id: 'p2', kind: 'part', name: 'The Critic' },
];

const QUESTION = 'What did I say about work deadlines?';

function gate(question = QUESTION, candidates = CANDIDATES, lastAskedAt: number | null = null): GroundedRecallResult {
  return groundRecall({ question, candidates, now: NOW, lastAskedAt });
}

const ENOUGH = gate();
const THIN = gate(QUESTION, [entry('e1', 'work deadlines again'), entry('e3', 'work deadlines', 'recording')]);

const ok = (answer: unknown): RecallFetch => ({ ok: true, answer });
const failed = (error: unknown): RecallFetch => ({ ok: false, error });

function outcome(input: Partial<Parameters<typeof recallOutcome>[0]> = {}): RecallOutcome {
  return recallOutcome({ question: QUESTION, gate: ENOUGH, roster: ROSTER, ...input });
}

const FAILED_RETRY: RecallOutcome = { kind: 'failed', canRetry: true };
const FAILED_FINAL: RecallOutcome = { kind: 'failed', canRetry: false };

describe('recallOutcome', () => {
  it('answers when the gate passes', () => {
    expect(
      outcome({ fetch: ok({ text: 'The Planner met your deadlines.', citeIds: ['e1', 'p1'] }) }),
    ).toEqual({ kind: 'answered', text: 'The Planner met your deadlines.', citeIds: ['e1', 'p1'] });
  });

  it('checks the crisis signal before anything else, answer or not', () => {
    const question = 'I want to die over these work deadlines';
    expect(
      recallOutcome({
        question,
        gate: gate(question),
        fetch: ok({ text: 'Deadlines.', citeIds: ['e1'] }),
        roster: ROSTER,
      }),
    ).toEqual({ kind: 'support' });
    expect(recallOutcome({ question, gate: THIN, roster: ROSTER })).toEqual({ kind: 'support' });
  });

  it('reports an empty question', () => {
    expect(outcome({ question: '  ', gate: gate('  ') })).toEqual({ kind: 'empty_question' });
  });

  it('reports the cooldown without its remaining time', () => {
    const cooling = gate(QUESTION, CANDIDATES, NOW - 1_000);
    expect(cooling).toMatchObject({ ok: false, error: 'cooldown' });
    expect(outcome({ gate: cooling })).toEqual({ kind: 'cooldown' });
  });

  it('treats an unreadable clock as a failure worth retrying', () => {
    expect(outcome({ gate: gate(QUESTION, CANDIDATES, Number.NaN) })).toEqual(FAILED_RETRY);
  });

  it('refuses thin evidence, whatever the fetch holds', () => {
    expect(THIN).toMatchObject({ ok: true, verdict: 'thin' });
    expect(outcome({ gate: THIN })).toEqual({ kind: 'thin' });
    expect(outcome({ gate: THIN, fetch: ok({ text: 'Deadlines.', citeIds: ['e1'] }) })).toEqual({
      kind: 'thin',
    });
    expect(outcome({ gate: THIN, fetch: failed(new Error('boom')) })).toEqual({ kind: 'thin' });
  });

  it('never reads a missing result on enough evidence as an empty answer', () => {
    expect(outcome()).toEqual(FAILED_RETRY);
  });

  it('reports a withdrawn account from a failed fetch', () => {
    expect(outcome({ fetch: failed(new Error(`denied: ${CONSENT_WITHDRAWN_MARKER}`)) })).toEqual({
      kind: 'withdrawn',
    });
  });

  it.each([
    ['an Error', new Error('network down')],
    ['a thrown string', 'offline'],
    ['a thrown object', { status: 500 }],
    ['nothing', undefined],
  ])('turns any other failed fetch (%s) into a retryable failure', (_label, error) => {
    expect(outcome({ fetch: failed(error) })).toEqual(FAILED_RETRY);
  });

  it('reports a withdrawn reply from the server', () => {
    expect(outcome({ fetch: ok({ reason: 'withdrawn' }) })).toEqual({ kind: 'withdrawn' });
  });

  it.each(['lookup_failed', 'invalid_input'])('turns a %s reply into a retryable failure', (reason) => {
    expect(outcome({ fetch: ok({ reason }) })).toEqual(FAILED_RETRY);
  });

  it.each([
    ['a null answer', null],
    ['an unknown reply', { reason: 'something_new' }],
    ['a refusal with no reason', { ok: false }],
    ['a blank answer', { text: '', citeIds: ['e1'] }],
  ])('treats %s as nothing answered, with a retry', (_label, answer) => {
    expect(outcome({ fetch: ok(answer) })).toEqual(FAILED_RETRY);
  });

  it('reports a thin reply from the server as thin, not a failure', () => {
    expect(outcome({ fetch: ok({ ok: false, reason: 'thin' }) })).toEqual({ kind: 'thin' });
  });

  it('rejects an answer that cites only a part, without a retry', () => {
    expect(outcome({ fetch: ok({ text: 'The Planner spoke.', citeIds: ['p1'] }) })).toEqual(FAILED_FINAL);
  });

  it('gives support, not an answer, when the answer itself carries crisis language', () => {
    expect(
      outcome({ fetch: ok({ text: 'You wrote that you wanted to die over deadlines.', citeIds: ['e1'] }) }),
    ).toEqual({ kind: 'support' });
  });

  it('passes entry text through, so a person a cited entry names is accepted', () => {
    const roster: readonly RecallRosterItem[] = [...ROSTER, { id: 'x1', kind: 'person', name: 'Maya' }];
    const answer = ok({ text: 'You talked with Maya about deadlines.', citeIds: ['e1'] });
    expect(outcome({ roster, fetch: answer })).toEqual(FAILED_FINAL);
    expect(
      outcome({ roster, fetch: answer, entryTexts: { e1: 'work deadlines again, told Maya' } }),
    ).toMatchObject({ kind: 'answered' });
  });

  it('rejects an uncited answer without a retry', () => {
    expect(outcome({ fetch: ok({ text: 'You seem tired.', citeIds: [] }) })).toEqual(FAILED_FINAL);
  });

  it('rejects an answer citing an entry that is still recording', () => {
    expect(outcome({ fetch: ok({ text: 'Deadlines.', citeIds: ['e1', 'e3'] }) })).toEqual(FAILED_FINAL);
  });

  it('rejects an answer naming a part the evidence does not hold', () => {
    expect(outcome({ fetch: ok({ text: 'The Critic spoke up.', citeIds: ['e1'] }) })).toEqual(
      FAILED_FINAL,
    );
  });

  it('decides before any fetch: a crisis or thin ask never fetches, an enough selection does', () => {
    expect(recallPreflight({ question: QUESTION, gate: ENOUGH })).toEqual({ kind: 'fetch', selection: ENOUGH });
    expect(recallPreflight({ question: 'I want to die over work deadlines', gate: ENOUGH })).toEqual({
      kind: 'support',
    });
    expect(recallPreflight({ question: QUESTION, gate: THIN })).toEqual({ kind: 'thin' });
    expect(recallPreflight({ question: '  ', gate: gate('  ') })).toEqual({ kind: 'empty_question' });
    expect(recallPreflight({ question: QUESTION, gate: gate(QUESTION, CANDIDATES, NOW - 1_000) })).toEqual({
      kind: 'cooldown',
    });
  });

  it('carries no share, export or persist field on any outcome', () => {
    const outcomes: RecallOutcome[] = [
      outcome({ fetch: ok({ text: 'Deadlines.', citeIds: ['e1'] }) }),
      outcome({ gate: THIN }),
      outcome(),
      outcome({ fetch: ok({ reason: 'withdrawn' }) }),
    ];
    for (const result of outcomes) {
      for (const key of Object.keys(result)) {
        expect(key).not.toMatch(/share|export|persist|save|copy/i);
      }
    }
  });
});
