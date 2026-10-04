import type { EntryFinding, EntryFindings } from '../../../../supabase/entryFindingsMapper';
import {
  buildSummary,
  classifyFindings,
  isNewFinding,
  phase1Announcement,
  phase1LateKeys,
  phase1Line,
  phase2Announcement,
  phase2Keys,
  phase2Lines,
  resolveSubjectName,
  type Phase2Items,
} from '../entryChangeSummary';

const AT = Date.parse('2026-10-01T11:58:00.123Z');
const BEFORE = AT - 86_400_000;

const finding = (id: string, name: string, firstSeenMs: number | null): EntryFinding => ({ id, name, firstSeenMs });
const findings = (over: Partial<EntryFindings> = {}): EntryFindings => ({
  entryId: 'e1',
  effectiveAtMs: AT,
  reflection: null,
  subject: null,
  parts: [],
  people: [],
  insightIds: [],
  fromTake: true,
  ...over,
});
const NO_PHASE2: Phase2Items = { insightCount: 0, promptCount: 0, reflectionReady: false, mergeLines: [] };

describe('isNewFinding', () => {
  it('is new when first seen at the entry, to the millisecond', () => {
    expect(isNewFinding(finding('p', 'P', AT), AT)).toBe(true);
    expect(isNewFinding(finding('p', 'P', AT + 1), AT)).toBe(true);
  });

  it('is updated when first seen before the entry', () => {
    expect(isNewFinding(finding('p', 'P', AT - 1), AT)).toBe(false);
  });

  it('counts an unknown date as updated, never as new', () => {
    expect(isNewFinding(finding('p', 'P', null), AT)).toBe(false);
    expect(isNewFinding(finding('p', 'P', AT), null)).toBe(false);
  });
});

describe('classifyFindings', () => {
  it('counts parts and people, and which of each are new', () => {
    const counts = classifyFindings(findings({
      parts: [finding('p1', 'Critic', AT), finding('p2', 'Judge', BEFORE)],
      people: [finding('m1', 'Teddy', BEFORE)],
    }));
    expect(counts).toEqual({ parts: { total: 2, fresh: 1 }, people: { total: 1, fresh: 0 } });
  });
});

describe('classifyFindings, for an entry that is not a take', () => {
  it('calls nothing new: a backdated entry’s dates cannot say', () => {
    const f = findings({ fromTake: false, effectiveAtMs: BEFORE, parts: [finding('p1', 'Critic', BEFORE)] });
    expect(classifyFindings(f).parts).toEqual({ total: 1, fresh: 0 });
  });
});

describe('phase1Line', () => {
  it('reads people then parts, with how many are new', () => {
    expect(phase1Line(findings({
      parts: [finding('p1', 'Critic', AT), finding('p2', 'Judge', BEFORE)],
      people: [finding('m1', 'Teddy', BEFORE)],
    }))).toBe('1 person · 2 parts (1 new)');
  });

  it('says "new" up front when every one is new', () => {
    expect(phase1Line(findings({ parts: [finding('p1', 'A', AT), finding('p2', 'B', AT)] }))).toBe('2 new parts');
    expect(phase1Line(findings({ people: [finding('m1', 'Teddy', AT)] }))).toBe('1 new person');
  });

  it('pluralizes people and parts', () => {
    expect(phase1Line(findings({
      people: [finding('m1', 'A', BEFORE), finding('m2', 'B', AT)],
      parts: [finding('p1', 'C', BEFORE)],
    }))).toBe('2 people (1 new) · 1 part');
  });

  it('says so when the entry found no parts and no people', () => {
    expect(phase1Line(findings())).toBe('No parts or people this time');
  });

  it('is nothing until the findings arrive', () => {
    expect(phase1Line(null)).toBeNull();
  });
});

describe('resolveSubjectName', () => {
  const sources = { parts: [{ id: 'p1', name: 'Critic' }], mentions: [{ id: 'm1', name: 'Teddy' }] };

  it('names a part or person from the store first', () => {
    expect(resolveSubjectName({ kind: 'part', id: 'p1' }, sources, null)).toBe('Critic');
    expect(resolveSubjectName({ kind: 'mention', id: 'm1' }, sources, null)).toBe('Teddy');
  });

  it('falls back to the names the findings carry, for one outside the store top 20', () => {
    const found = findings({ parts: [finding('p9', 'Helper', AT)], people: [finding('m9', 'Marisol', AT)] });
    expect(resolveSubjectName({ kind: 'part', id: 'p9' }, sources, found)).toBe('Helper');
    expect(resolveSubjectName({ kind: 'mention', id: 'm9' }, sources, found)).toBe('Marisol');
  });

  it('names nothing it cannot find, and never an entry or an insight', () => {
    expect(resolveSubjectName({ kind: 'part', id: 'gone' }, sources, findings())).toBeNull();
    expect(resolveSubjectName({ kind: 'entry', id: 'e0' }, sources, null)).toBeNull();
    expect(resolveSubjectName({ kind: 'insight', id: 'i0' }, sources, null)).toBeNull();
    expect(resolveSubjectName(null, sources, null)).toBeNull();
  });
});

describe('phase2Lines', () => {
  it('lists each late arrival on its own line', () => {
    expect(phase2Lines({ insightCount: 1, promptCount: 3, reflectionReady: true, mergeLines: ['Possible match: Teddy and Theodore'] }))
      .toEqual(['New insight', '3 new prompts below', 'Reflection ready', 'Possible match: Teddy and Theodore']);
  });

  it('pluralizes, and leaves out what never arrived', () => {
    expect(phase2Lines({ ...NO_PHASE2, insightCount: 2, promptCount: 1 })).toEqual(['2 new insights', '1 new prompt below']);
    expect(phase2Lines(NO_PHASE2)).toEqual([]);
  });

  it('shows two possible matches, then how many more', () => {
    expect(phase2Lines({ ...NO_PHASE2, mergeLines: ['a', 'b', 'c'] })).toEqual(['a', 'b', '+1 more possible match']);
    expect(phase2Lines({ ...NO_PHASE2, mergeLines: ['a', 'b', 'c', 'd'] })).toEqual(['a', 'b', '+2 more possible matches']);
  });
});

describe('buildSummary', () => {
  it('titles the card with its subject and reads every line in its label', () => {
    const summary = buildSummary({
      subjectName: 'Teddy',
      findings: findings({ people: [finding('m1', 'Teddy', BEFORE)] }),
      loadState: 'ready',
      phase2: { ...NO_PHASE2, insightCount: 1 },
      watching: true,
    });
    expect(summary).toEqual({
      title: 'Your entry about Teddy is ready',
      lines: ['1 person', 'New insight'],
      pendingLine: 'Still looking for more…',
      accessibilityLabel: 'Your entry about Teddy is ready. 1 person. New insight. Still looking for more',
    });
  });

  it('reads the separator as a pause, not a symbol', () => {
    const summary = buildSummary({
      subjectName: null,
      findings: findings({ people: [finding('m1', 'A', BEFORE)], parts: [finding('p1', 'B', AT)] }),
      loadState: 'ready',
      phase2: NO_PHASE2,
      watching: false,
    });
    expect(summary.title).toBe('Your entry is ready');
    expect(summary.pendingLine).toBeNull();
    expect(summary.accessibilityLabel).toBe('Your entry is ready. 1 person, 1 new part');
  });

  it('shows only the title while the findings load', () => {
    const summary = buildSummary({ subjectName: null, findings: null, loadState: 'loading', phase2: NO_PHASE2, watching: true });
    expect(summary.lines).toEqual([]);
    expect(summary.accessibilityLabel).toBe('Your entry is ready. Still looking for more');
  });

  it('says it could not load what the entry found, and stops promising more', () => {
    const summary = buildSummary({ subjectName: null, findings: null, loadState: 'failed', phase2: NO_PHASE2, watching: true });
    expect(summary.lines).toEqual(['Couldn’t load what it found']);
    expect(summary.pendingLine).toBeNull();
    expect(summary.accessibilityLabel).toBe('Your entry is ready. Couldn’t load what it found');
  });
});

describe('announcements', () => {
  const NAMES = ['Teddy', 'Theodore', 'Critic'];
  const noNames = (text: string) => NAMES.forEach((name) => expect(text).not.toContain(name));

  it('speaks counts only when the entry is ready', () => {
    const text = phase1Announcement(findings({
      people: [finding('m1', 'Teddy', BEFORE)],
      parts: [finding('p1', 'Critic', AT), finding('p2', 'Theodore', AT)],
    }));
    expect(text).toBe('Entry ready. 1 person, 2 parts noticed.');
    noNames(text);
  });

  it('speaks a single kind, nothing found, or no findings at all', () => {
    expect(phase1Announcement(findings({ parts: [finding('p1', 'Critic', AT)] }))).toBe('Entry ready. 1 part noticed.');
    expect(phase1Announcement(findings({ people: [finding('m1', 'A', AT), finding('m2', 'B', AT)] })))
      .toBe('Entry ready. 2 people noticed.');
    expect(phase1Announcement(findings())).toBe('Entry ready. No parts or people this time.');
    expect(phase1Announcement(null)).toBe('Entry ready.');
  });

  it('folds late items already present into the first announcement', () => {
    const items: Phase2Items = { ...NO_PHASE2, insightCount: 1, reflectionReady: true };
    expect(phase1Announcement(findings({ parts: [finding('p1', 'Critic', AT)] }), items))
      .toBe('Entry ready. 1 part noticed. A new insight, reflection ready.');
    expect(phase1Announcement(null, NO_PHASE2)).toBe('Entry ready.');
    expect(phase1LateKeys(items)).toEqual(['insight', 'reflection']);
    expect(phase1LateKeys(null)).toEqual([]);
  });

  it('lists the late arrivals it has to speak, in a fixed order', () => {
    const items: Phase2Items = { insightCount: 1, promptCount: 3, reflectionReady: true, mergeLines: ['Possible match: Teddy and Theodore'] };
    expect(phase2Keys(items)).toEqual(['insight', 'prompts', 'reflection', 'merge']);
    expect(phase2Keys(NO_PHASE2)).toEqual([]);
    const text = phase2Announcement(items, ['merge', 'insight', 'prompts', 'reflection']);
    expect(text).toBe('Entry update: a new insight, 3 new prompts, reflection ready, a possible match.');
    noNames(text);
  });

  it('pluralizes what it speaks', () => {
    expect(phase2Announcement({ ...NO_PHASE2, insightCount: 2, promptCount: 1, mergeLines: ['a', 'b'] }, ['insight', 'prompts', 'merge']))
      .toBe('Entry update: 2 new insights, 1 new prompt, 2 possible matches.');
  });
});
