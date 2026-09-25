import {
  EMPTY_VISIT_DRAFT,
  VISIT_NOTE_MAX,
  createPartVisitInput,
  retimedVisitInput,
  savedVisitRow,
  visitClientKey,
  visitNoteForSave,
  visitTimes,
  withNote,
  withStanceTapped,
  type VisitDraft,
} from '../visitDraft';

// GOO-609: the Visit's draft and the payload it sends. create_visit answers a key it has seen
// with the stored id before it checks anything else, so a sent payload is frozen, and only a
// clock refusal (which proves nothing was stored) changes it: new times, same key.

const PART = '7a1d3c52-0b8e-4f7a-9d61-2c4b5e6f7a8b';
const STARTED = Date.UTC(2026, 8, 25, 10, 0, 0);
const NOW = STARTED + 4 * 60_000;

function frozen(draft: VisitDraft): VisitDraft {
  return Object.freeze({ ...draft });
}

describe('the draft', () => {
  it('starts with no stance and no note', () => {
    expect(EMPTY_VISIT_DRAFT).toEqual({ stance: null, note: '' });
  });

  it('selects, switches and clears a stance, each time as a new draft', () => {
    const empty = frozen(EMPTY_VISIT_DRAFT);
    const curious = withStanceTapped(empty, 'curious');
    expect(curious).toEqual({ stance: 'curious', note: '' });
    expect(curious).not.toBe(empty);

    const blended = withStanceTapped(frozen(curious), 'blended');
    expect(blended).toEqual({ stance: 'blended', note: '' });

    // Tapping the chosen word again clears it: the stance is optional.
    const cleared = withStanceTapped(frozen(blended), 'blended');
    expect(cleared).toEqual({ stance: null, note: '' });
    expect(empty).toEqual({ stance: null, note: '' });
  });

  it('keeps the note when the stance changes, and the stance when the note does', () => {
    const noted = withNote(frozen({ stance: 'curious', note: '' }), 'It wanted a rest.');
    expect(noted).toEqual({ stance: 'curious', note: 'It wanted a rest.' });
    expect(withStanceTapped(frozen(noted), 'observing')).toEqual({ stance: 'observing', note: 'It wanted a rest.' });
  });

  it('caps the note at the column limit', () => {
    expect(VISIT_NOTE_MAX).toBe(2000);
  });
});

describe('visitNoteForSave', () => {
  it('trims every kind of whitespace, so the stored note equals the local one', () => {
    expect(visitNoteForSave('  hi\n')).toBe('hi');
  });

  it.each(['   ', '\n\t', ''])('sends no note for %p', (raw) => {
    expect(visitNoteForSave(raw)).toBeNull();
  });
});

describe('visitTimes', () => {
  it('spans from the screen opening to the save', () => {
    expect(visitTimes(STARTED, NOW)).toEqual({
      startedAt: '2026-09-25T10:00:00.000Z',
      completedAt: '2026-09-25T10:04:00.000Z',
    });
  });

  // create_visit refuses completed < started, and the device clock can be set back mid-Visit.
  it('never ends before it starts when the clock steps back', () => {
    const back = STARTED - 60_000;
    expect(visitTimes(STARTED, back)).toEqual({
      startedAt: new Date(back).toISOString(),
      completedAt: new Date(back).toISOString(),
    });
  });

  it('keeps a start in the past when the clock steps forward', () => {
    const ahead = STARTED + 3 * 3_600_000;
    expect(visitTimes(STARTED, ahead)).toEqual({
      startedAt: '2026-09-25T10:00:00.000Z',
      completedAt: new Date(ahead).toISOString(),
    });
  });
});

describe('visitClientKey', () => {
  it('names the part and the moment the screen opened', () => {
    expect(visitClientKey(PART, STARTED)).toBe(`visit:${PART}:${STARTED}`);
  });

  it('fits the server\'s 200-character limit with a uuid part id', () => {
    expect(visitClientKey(PART, STARTED).length).toBeLessThan(60);
  });
});

describe('createPartVisitInput', () => {
  it('builds the payload from the draft, with the note trimmed', () => {
    const input = createPartVisitInput({
      partId: PART,
      promptId: 'unblend-manager-feel',
      clientKey: visitClientKey(PART, STARTED),
      startedMs: STARTED,
      nowMs: NOW,
      draft: frozen({ stance: 'curious', note: '  It wanted a rest. ' }),
    });
    expect(input).toEqual({
      partId: PART,
      promptId: 'unblend-manager-feel',
      startedAt: '2026-09-25T10:00:00.000Z',
      completedAt: '2026-09-25T10:04:00.000Z',
      stance: 'curious',
      note: 'It wanted a rest.',
      clientKey: `visit:${PART}:${STARTED}`,
    });
    expect(Object.keys(input).sort()).toEqual(
      ['clientKey', 'completedAt', 'note', 'partId', 'promptId', 'stance', 'startedAt'],
    );
  });

  // The server requires neither a stance nor a note.
  it('sends an empty draft as a Visit with neither', () => {
    const input = createPartVisitInput({
      partId: PART,
      promptId: 'unblend-unknown-name',
      clientKey: 'k',
      startedMs: STARTED,
      nowMs: NOW,
      draft: EMPTY_VISIT_DRAFT,
    });
    expect(input).toEqual(expect.objectContaining({ stance: null, note: null }));
  });
});

describe('retimedVisitInput', () => {
  // The screen opened on a clock an hour fast, so the save was refused as invalid_visit_times.
  const fast = STARTED + 3_600_000;
  const sent = Object.freeze(createPartVisitInput({
    partId: PART,
    promptId: 'unblend-manager-feel',
    clientKey: 'visit:first-send',
    startedMs: fast,
    nowMs: fast + 4 * 60_000,
    draft: { stance: 'critical', note: 'Loud today.' },
  }));

  it('changes only the times, keeping the key, stance, note and prompt', () => {
    const retimed = retimedVisitInput(sent, STARTED, NOW);
    expect(retimed).toEqual({
      ...sent,
      startedAt: '2026-09-25T10:00:00.000Z',
      completedAt: '2026-09-25T10:04:00.000Z',
    });
    expect(retimed.clientKey).toBe('visit:first-send');
    expect(retimed).not.toBe(sent);
  });

  it('clears the refusal once the clock is fixed, although the screen opened on the fast one', () => {
    const fixed = STARTED + 10 * 60_000;
    const retimed = retimedVisitInput(sent, fast, fixed);
    expect(retimed.startedAt).toBe(new Date(fixed).toISOString());
    expect(retimed.completedAt).toBe(new Date(fixed).toISOString());
    expect(retimed.clientKey).toBe('visit:first-send');
  });
});

describe('savedVisitRow', () => {
  it('is the row the server stored for that payload', () => {
    const input = createPartVisitInput({
      partId: PART,
      promptId: 'unblend-manager-feel',
      clientKey: 'k',
      startedMs: STARTED,
      nowMs: NOW,
      draft: { stance: 'compassionate', note: 'Thanked it.' },
    });
    expect(savedVisitRow('v1', input)).toEqual({
      id: 'v1',
      partId: PART,
      promptId: 'unblend-manager-feel',
      stance: 'compassionate',
      note: 'Thanked it.',
      startedAt: input.startedAt,
      completedAt: input.completedAt,
    });
  });
});
