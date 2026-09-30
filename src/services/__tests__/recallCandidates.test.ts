import recallContract from '../recall-contract.json';
import {
  type RecallEntrySource,
  type RecallMentionSource,
  type RecallPartSource,
  buildEntryTexts,
  buildRecallCandidates,
  buildRecallRoster,
  isExilePart,
  recallEntryText,
  recallMentionKind,
} from '../recallCandidates';

// GOO-788: the store's records as recall's inputs. The server mirrors the exile and mention-kind
// rules, so both are pinned here against the shared contract.

const entry = (id: string, extra: Partial<RecallEntrySource> = {}): RecallEntrySource => ({
  id,
  transcript: 'talked about the garden',
  status: 'enriched',
  ...extra,
});

const PARTS: RecallPartSource[] = [
  { id: 'p1', name: 'The Planner', roleCategory: 'MANAGER', description: 'keeps lists', summary: 'plans ahead' },
  { id: 'p2', name: 'Little One', roleCategory: 'exile', summary: 'old hurt' },
];

const MENTIONS: RecallMentionSource[] = [
  { id: 'm1', name: 'Maya', type: 'person', summary: 'a friend' },
  { id: 'm2', name: 'Juniper', type: 'pet' },
  { id: 'm3', name: 'The office', type: 'place' },
  { id: 'm4', name: 'Quarterly review', type: 'situation' },
];

describe('recallEntryText', () => {
  it('joins the title, summary and transcript, skipping blanks', () => {
    expect(recallEntryText(entry('e1', { title: ' Garden ', analysis: { summary: 'Weeding' } }))).toBe(
      'Garden\nWeeding\ntalked about the garden',
    );
    expect(recallEntryText({ id: 'e2', status: 'enriched', title: '  ', analysis: {} })).toBe('');
  });
});

describe('buildRecallCandidates', () => {
  const candidates = buildRecallCandidates({
    entries: [entry('e1'), entry('e2', { status: 'transcribing' })],
    pipelineStatuses: { e1: { status: 'analyzing' }, other: undefined },
    parts: PARTS,
    mentions: MENTIONS,
  });

  it('carries the stored status, and the live status when one is known, so the live one wins', () => {
    expect(candidates[0]).toEqual({
      kind: 'entry',
      id: 'e1',
      text: 'talked about the garden',
      status: 'enriched',
      liveStatus: 'analyzing',
    });
    expect(candidates[1]).toEqual({ kind: 'entry', id: 'e2', text: 'talked about the garden', status: 'transcribing' });
  });

  it('drops an EXILE part from the candidates, in any letter case', () => {
    expect(candidates.filter((c) => c.kind === 'part')).toEqual([
      { kind: 'part', id: 'p1', text: 'The Planner\nkeeps lists\nplans ahead' },
    ]);
  });

  it('maps pet and place to person, and keeps situation', () => {
    expect(candidates.filter((c) => c.kind !== 'entry' && c.kind !== 'part').map((c) => [c.id, c.kind])).toEqual([
      ['m1', 'person'],
      ['m2', 'person'],
      ['m3', 'person'],
      ['m4', 'situation'],
    ]);
  });

  it('does not read a status inherited from the prototype', () => {
    const [only] = buildRecallCandidates({
      entries: [entry('toString')],
      pipelineStatuses: {},
      parts: [],
      mentions: [],
    });
    expect(only).not.toHaveProperty('liveStatus');
  });
});

describe('buildRecallRoster', () => {
  it('keeps exiles marked withheld, so an answer naming one is always refused', () => {
    expect(buildRecallRoster(PARTS, MENTIONS)).toEqual([
      { id: 'p1', kind: 'part', name: 'The Planner' },
      { id: 'p2', kind: 'part', name: 'Little One', withheld: true },
      { id: 'm1', kind: 'person', name: 'Maya' },
      { id: 'm2', kind: 'person', name: 'Juniper' },
      { id: 'm3', kind: 'person', name: 'The office' },
      { id: 'm4', kind: 'situation', name: 'Quarterly review' },
    ]);
  });
});

describe('buildEntryTexts', () => {
  it('gives each selected entry its matched text, and nothing for a part or a missing entry', () => {
    const selection = {
      evidence: [
        { id: 'e1', kind: 'entry' },
        { id: 'p1', kind: 'part' },
        { id: 'gone', kind: 'entry' },
      ],
    };
    expect(buildEntryTexts(selection, [entry('e1', { title: 'Garden' })])).toEqual({
      e1: 'Garden\ntalked about the garden',
    });
  });
});

describe('the recall contract', () => {
  it('maps mention kinds exactly as the manifest says the server does', () => {
    const map = recallContract.mentionKindMap as Record<string, string>;
    for (const type of ['person', 'pet', 'place', 'situation', 'scenario']) {
      expect(recallMentionKind(type)).toBe(Object.hasOwn(map, type) ? map[type] : map['*']);
    }
  });

  it('treats EXILE as an exile and nothing else', () => {
    expect(isExilePart({ roleCategory: 'EXILE' })).toBe(true);
    expect(isExilePart({ roleCategory: 'FIREFIGHTER' })).toBe(false);
  });
});
