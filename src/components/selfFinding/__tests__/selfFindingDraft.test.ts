import { SELF_FINDING_PROMPTS } from '../../../services/selfFindingPrompts';
import {
  EMPTY_SELF_FINDING_DRAFT,
  createSelfFindingVisitInput,
  selfFindingClientKey,
  selfFindingLabelWord,
  selfFindingPayloadToSend,
  selfFindingPromptAt,
  selfFindingStart,
  selfFindingStartOffset,
  withLabelTapped,
  withSelfFindingNote,
} from '../selfFindingDraft';

// GOO-706: the practice's draft and its one create_visit payload, frozen once sent.

const OPENED = Date.parse('2026-09-25T10:00:00.000Z');
const HOUR = 3_600_000;

describe('the draft', () => {
  it('starts empty and frozen', () => {
    expect(EMPTY_SELF_FINDING_DRAFT).toEqual({ label: null, note: '' });
    expect(Object.isFrozen(EMPTY_SELF_FINDING_DRAFT)).toBe(true);
  });

  it('chooses one word, and clears it when tapped again', () => {
    const calm = withLabelTapped(EMPTY_SELF_FINDING_DRAFT, 'calm');
    expect(calm.label).toBe('calm');
    expect(withLabelTapped(calm, 'mixed').label).toBe('mixed');
    expect(withLabelTapped(calm, 'calm').label).toBeNull();
    expect(EMPTY_SELF_FINDING_DRAFT.label).toBeNull();
  });

  it('keeps the note as typed', () => {
    expect(withSelfFindingNote(EMPTY_SELF_FINDING_DRAFT, ' Slower. ')).toEqual({ label: null, note: ' Slower. ' });
  });
});

describe('selfFindingLabelWord', () => {
  it.each([
    ['curiosity', 'curiosity'],
    ['calm', 'calm'],
    ['mixed', 'mixed'],
    ['Calm', null],
    ['peaceful', null],
    [null, null],
  ])('reads %p as %p', (raw, word) => {
    expect(selfFindingLabelWord(raw)).toBe(word);
  });
});

describe('where the prompts start', () => {
  it('is the hours since the epoch, so the same hour starts on the same prompt', () => {
    expect(selfFindingStartOffset(OPENED)).toBe(OPENED / HOUR);
    expect(selfFindingStartOffset(OPENED + HOUR - 1)).toBe(OPENED / HOUR);
    expect(selfFindingStartOffset(OPENED + HOUR)).toBe(OPENED / HOUR + 1);
  });

  it('starts consecutive hours on different prompts', () => {
    const first = selfFindingPromptAt(selfFindingStartOffset(OPENED), 0);
    const next = selfFindingPromptAt(selfFindingStartOffset(OPENED + HOUR), 0);
    expect(next.id).not.toBe(first.id);
  });

  // 24 mod 7 is 3, which shares no factor with 7.
  it('visits every prompt over a week of practices at the same time of day', () => {
    const ids = Array.from({ length: 7 }, (_, day) =>
      selfFindingPromptAt(selfFindingStartOffset(OPENED + day * 24 * HOUR), 0).id);
    expect(new Set(ids).size).toBe(SELF_FINDING_PROMPTS.length);
  });

  it('rotates through all seven with "Another prompt", and wraps', () => {
    const offset = selfFindingStartOffset(OPENED);
    const ids = Array.from({ length: 7 }, (_, turns) => selfFindingPromptAt(offset, turns).id);
    expect(new Set(ids).size).toBe(7);
    expect(selfFindingPromptAt(offset, 7)).toBe(selfFindingPromptAt(offset, 0));
  });
});

describe('the start', () => {
  it('mints the key and the offset from when the screen opened', () => {
    expect(selfFindingStart(OPENED)).toEqual({
      startedMs: OPENED,
      clientKey: `self-finding:${OPENED}`,
      offset: OPENED / HOUR,
    });
    expect(selfFindingClientKey(OPENED)).toBe(`self-finding:${OPENED}`);
    expect(selfFindingClientKey(OPENED).length).toBeLessThanOrEqual(200);
  });
});

describe('the payload', () => {
  const fresh = (nowMs: number, draft = EMPTY_SELF_FINDING_DRAFT) => ({
    promptId: 'body-settle',
    clientKey: `self-finding:${OPENED}`,
    startedMs: OPENED,
    nowMs,
    draft,
  });

  it('builds a bare practice with nulls', () => {
    expect(createSelfFindingVisitInput(fresh(OPENED + 60_000))).toEqual({
      promptId: 'body-settle',
      startedAt: new Date(OPENED).toISOString(),
      completedAt: new Date(OPENED + 60_000).toISOString(),
      label: null,
      note: null,
      clientKey: `self-finding:${OPENED}`,
    });
  });

  it('carries the word and the trimmed note', () => {
    const draft = { label: 'curiosity' as const, note: '  Softer.\n' };
    expect(createSelfFindingVisitInput(fresh(OPENED, draft))).toMatchObject({ label: 'curiosity', note: 'Softer.' });
  });

  it('never starts after it ends when the clock went back', () => {
    const input = createSelfFindingVisitInput(fresh(OPENED - 5_000));
    expect(input.startedAt).toBe(input.completedAt);
  });

  it('builds from the draft on the first send', () => {
    expect(selfFindingPayloadToSend(null, { kind: 'draft' }, fresh(OPENED + 1))).toEqual(
      createSelfFindingVisitInput(fresh(OPENED + 1)),
    );
  });

  it('resends a sent payload unchanged, whatever the draft says now', () => {
    const sent = createSelfFindingVisitInput(fresh(OPENED + 1));
    const edited = fresh(OPENED + 90_000, { label: 'mixed', note: 'Different.' });
    expect(selfFindingPayloadToSend(sent, { kind: 'failed', refusal: 'retry' }, edited)).toBe(sent);
  });

  it('re-times a sent payload after a clock refusal, under the same key and words', () => {
    const sent = createSelfFindingVisitInput(fresh(OPENED + 1, { label: 'calm', note: 'Kept.' }));
    const retried = selfFindingPayloadToSend(sent, { kind: 'failed', refusal: 'clock' }, fresh(OPENED + 90_000));
    expect(retried).toEqual({ ...sent, completedAt: new Date(OPENED + 90_000).toISOString() });
  });
});
