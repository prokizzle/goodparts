import recallContract from '../recall-contract.json';
import { RECALL_MAX_EVIDENCE, RECALL_MIN_ENTRY_EVIDENCE, groundRecall } from '../groundedRecall';
import { RECALL_MAX_QUESTION_LENGTH, recallFetchFromInvoke, recallRequestBody } from '../recallRequest';

// GOO-788: the request the app sends and how its reply is read. Any error is a failed fetch.

describe('recallRequestBody', () => {
  it('sends the trimmed question and exactly the selected ids and kinds', () => {
    const gate = groundRecall({
      question: 'garden weeds',
      candidates: [
        { kind: 'entry', id: 'e1', text: 'garden weeds', status: 'enriched' },
        { kind: 'entry', id: 'e2', text: 'the garden weeds again', status: 'enriched' },
        { kind: 'part', id: 'p1', text: 'garden planner' },
      ],
      now: 1,
      lastAskedAt: null,
    });
    if (!gate.ok || gate.verdict !== 'enough') throw new Error('expected enough evidence');
    expect(recallRequestBody('  garden weeds  ', gate)).toEqual({
      question: 'garden weeds',
      evidence: [
        { id: 'e1', kind: 'entry' },
        { id: 'e2', kind: 'entry' },
        { id: 'p1', kind: 'part' },
      ],
    });
  });
});

describe('recallFetchFromInvoke', () => {
  it('reads a reply as an answer', () => {
    expect(recallFetchFromInvoke({ data: { text: 'a', citeIds: ['e1'] }, error: null })).toEqual({
      ok: true,
      answer: { text: 'a', citeIds: ['e1'] },
    });
    expect(recallFetchFromInvoke({ data: { reason: 'thin' }, error: undefined })).toEqual({
      ok: true,
      answer: { reason: 'thin' },
    });
  });

  it.each([
    ['a 404 for a function that is not deployed', { name: 'FunctionsHttpError', context: { status: 404 } }],
    ['a 503', { name: 'FunctionsHttpError', context: { status: 503 } }],
    ['a relay error', new Error('FunctionsRelayError')],
  ])('turns %s into a failed fetch, never an empty answer', (_label, error) => {
    expect(recallFetchFromInvoke({ data: null, error })).toEqual({ ok: false, error });
  });
});

describe('the recall contract', () => {
  it('holds the app constants equal to the manifest', () => {
    expect(RECALL_MAX_QUESTION_LENGTH).toBe(recallContract.maxQuestionLength);
    expect(RECALL_MAX_EVIDENCE).toBe(recallContract.maxEvidence);
    expect(RECALL_MIN_ENTRY_EVIDENCE).toBe(recallContract.minEntryEvidence);
  });
});
