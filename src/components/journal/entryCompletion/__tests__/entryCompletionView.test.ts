import type { EntryFindings } from '../../../../supabase/entryFindingsMapper';
import type { CompletionCard } from '../entryCompletionState';
import {
  MAX_PHASE2_ANNOUNCEMENTS,
  completionSummaryFor,
  phase2ItemsFor,
  phase2ToSpeak,
  shouldGivePhase1,
  type CompletionViewInput,
} from '../entryCompletionView';
import { promptContentKey, type NoveltyPrompt } from '../promptNovelty';

const AT = 1_000_000;
const prompt = (id: string, over: Partial<NoveltyPrompt> = {}): NoveltyPrompt => ({
  id, type: 'gap_fill', text: `Question ${id}`, targetKind: null, targetId: null, targetId2: null, ...over,
});
const findings = (over: Partial<EntryFindings> = {}): EntryFindings => ({
  entryId: 'e1', effectiveAtMs: AT, reflection: null, subject: null, parts: [], people: [], insightIds: [], fromTake: true, ...over,
});
const card = (over: Partial<CompletionCard> = {}): CompletionCard => ({
  entryId: 'e1',
  enrichedAtMs: AT,
  windowEndsAtMs: AT + 120_000,
  baselinePromptKeys: [promptContentKey(prompt('old'))],
  findings: findings(),
  loadState: 'ready',
  windowClosed: false,
  seenFinal: false,
  feedbackEligible: true,
  phase1Given: false,
  spokenPhase2: [],
  phase2Announcements: 0,
  ...over,
});
const input = (over: Partial<CompletionViewInput> = {}): CompletionViewInput => ({
  card: card(),
  serverPrompts: [prompt('old')],
  parts: [],
  mentions: [],
  storeEntry: undefined,
  ...over,
});

describe('phase2ItemsFor', () => {
  it('has nothing late when nothing arrived', () => {
    expect(phase2ItemsFor(input())).toEqual({ insightCount: 0, promptCount: 0, reflectionReady: false, mergeLines: [] });
    expect(phase2ItemsFor(input({ card: card({ findings: null }) })).insightCount).toBe(0);
  });

  it('counts insights, new prompts and merge prompts, naming the pair from the store or the findings', () => {
    const items = phase2ItemsFor(input({
      card: card({ findings: findings({ insightIds: ['i1'], people: [{ id: 'm2', name: 'Theodore', firstSeenMs: AT }] }) }),
      serverPrompts: [
        prompt('old'),
        prompt('n1'),
        prompt('n2', { type: 'disambiguate', targetKind: 'person', targetId: 'm1', targetId2: 'm2' }),
      ],
      mentions: [{ id: 'm1', name: 'Teddy' }],
    }));
    expect(items).toEqual({ insightCount: 1, promptCount: 1, reflectionReady: false, mergeLines: ['Possible match: Teddy and Theodore'] });
  });

  it('lists a possible match once, however many prompts say the same', () => {
    const merge = (id: string, over: Partial<NoveltyPrompt> = {}) =>
      prompt(id, { type: 'disambiguate', targetKind: 'person', targetId: 'm8', targetId2: 'm9', ...over });
    const items = phase2ItemsFor(input({
      serverPrompts: [prompt('old'), merge('n1'), merge('n2', { targetId: 'm7' }), merge('n3', { text: 'Same pair?' })],
    }));
    expect(items.mergeLines).toEqual(['Two people might be the same']);
  });

  it('takes a reflection from the read or from the store, and ignores a blank one', () => {
    expect(phase2ItemsFor(input({ card: card({ findings: findings({ reflection: 'Rest.' }) }) })).reflectionReady).toBe(true);
    expect(phase2ItemsFor(input({ storeEntry: { id: 'e1', status: 'enriched', analysis: { reflection: 'Rest.' } } })).reflectionReady)
      .toBe(true);
    expect(phase2ItemsFor(input({ storeEntry: { id: 'e1', status: 'enriched', analysis: { reflection: ' ' } } })).reflectionReady)
      .toBe(false);
  });
});

describe('completionSummaryFor', () => {
  it('names the subject the read carries', () => {
    const summary = completionSummaryFor(input({
      card: card({ findings: findings({ subject: { kind: 'mention', id: 'm1' } }) }),
      mentions: [{ id: 'm1', name: 'Teddy' }],
    }));
    expect(summary.title).toBe('Your entry about Teddy is ready');
    expect(summary.pendingLine).not.toBeNull();
  });

  it('falls back to the subject the store holds while the read is out', () => {
    const summary = completionSummaryFor(input({
      card: card({ findings: null, loadState: 'loading', windowClosed: true }),
      parts: [{ id: 'p1', name: 'Critic' }],
      storeEntry: { id: 'e1', status: 'enriched', subject: { kind: 'part', id: 'p1' } },
    }));
    expect(summary.title).toBe('Your entry about Critic is ready');
    expect(summary.pendingLine).toBeNull();
  });

  it('has no subject when neither has one', () => {
    expect(completionSummaryFor(input({ card: card({ findings: null }) })).title).toBe('Your entry is ready');
  });
});

describe('when to buzz and speak', () => {
  it('gives phase 1 once, on a focused Home, after the first read settles', () => {
    expect(shouldGivePhase1(card(), true)).toBe(true);
    expect(shouldGivePhase1(card({ loadState: 'failed', findings: null }), true)).toBe(true);
    expect(shouldGivePhase1(card(), false)).toBe(false);
    expect(shouldGivePhase1(card({ loadState: 'loading' }), true)).toBe(false);
    expect(shouldGivePhase1(card({ phase1Given: true }), true)).toBe(false);
    expect(shouldGivePhase1(card({ feedbackEligible: false }), true)).toBe(false);
  });

  const items = { insightCount: 1, promptCount: 2, reflectionReady: false, mergeLines: [] };

  it('speaks only the late items not yet spoken, after phase 1', () => {
    expect(phase2ToSpeak(card({ phase1Given: true }), items, true)).toEqual(['insight', 'prompts']);
    expect(phase2ToSpeak(card({ phase1Given: true, spokenPhase2: ['insight'] }), items, true)).toEqual(['prompts']);
  });

  it('stays quiet before phase 1, off Home, for a silent card, or after two updates', () => {
    expect(phase2ToSpeak(card(), items, true)).toEqual([]);
    expect(phase2ToSpeak(card({ phase1Given: true }), items, false)).toEqual([]);
    expect(phase2ToSpeak(card({ phase1Given: true, feedbackEligible: false }), items, true)).toEqual([]);
    expect(phase2ToSpeak(card({ phase1Given: true, phase2Announcements: MAX_PHASE2_ANNOUNCEMENTS }), items, true)).toEqual([]);
  });
});
