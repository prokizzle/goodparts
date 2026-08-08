import { firstCompletionHandoff, type HandoffInput } from '../firstCompletionHandoff';

const at = (iso: string) => new Date(iso);

const input = (over: Partial<HandoffInput> = {}): HandoffInput => ({
  entries: [{ id: 'a', status: 'enriched', createdAt: at('2026-08-01T10:00:00Z') }],
  liveStatuses: {},
  alreadySeen: false,
  canInterrupt: true,
  ...over,
});

describe('firstCompletionHandoff — when it fires', () => {
  it('hands off once an entry is enriched', () => {
    expect(firstCompletionHandoff(input())).toBe('a');
  });

  it('prefers the live status over the entry row, which only loadAll refreshes', () => {
    const out = firstCompletionHandoff(
      input({
        entries: [{ id: 'a', status: 'analyzing', createdAt: at('2026-08-01T10:00:00Z') }],
        liveStatuses: { a: { status: 'enriched' } },
      }),
    );
    expect(out).toBe('a');
  });
});

describe('firstCompletionHandoff — when it must not', () => {
  it('never fires twice', () => {
    expect(firstCompletionHandoff(input({ alreadySeen: true }))).toBeNull();
  });

  it('does not interrupt', () => {
    // canInterrupt is false while recording (navigating off a live take would lose it) AND
    // while the journal tab is unfocused. The second is the one that bit: a tab navigator
    // keeps every tab mounted, so the caller's effect runs even on Settings.
    expect(firstCompletionHandoff(input({ canInterrupt: false }))).toBeNull();
  });

  it('stays silent even with a perfectly good enriched entry, if it cannot interrupt', () => {
    // Pinning the precedence: no combination of ready-to-go inputs overrides canInterrupt.
    const out = firstCompletionHandoff(
      input({
        entries: [{ id: 'ready', status: 'enriched', createdAt: at('2026-08-01T10:00:00Z') }],
        liveStatuses: { ready: { status: 'enriched' } },
        alreadySeen: false,
        canInterrupt: false,
      }),
    );
    expect(out).toBeNull();
  });

  it('waits for enrichment, not merely for the entry to exist', () => {
    for (const status of ['received', 'transcribing', 'analyzing', 'unknown']) {
      expect(firstCompletionHandoff(input({ entries: [{ id: 'a', status }] }))).toBeNull();
    }
  });

  it('does not fire on a failed entry', () => {
    // The one-time moment is about showing what the app produces. A failure produces
    // nothing, and spending the event there would waste it on the occasion it conveys least.
    expect(firstCompletionHandoff(input({ entries: [{ id: 'a', status: 'failed' }] }))).toBeNull();
  });

  it('does nothing with no entries at all', () => {
    expect(firstCompletionHandoff(input({ entries: [] }))).toBeNull();
  });
});

describe('firstCompletionHandoff — which entry', () => {
  it('opens the one they made first, not the one that finished first', () => {
    // Three recorded in a burst; the second enriches first. "Your first entry" is the one
    // they made first, and that is the one they are thinking about.
    const out = firstCompletionHandoff(
      input({
        entries: [
          { id: 'second', status: 'enriched', createdAt: at('2026-08-01T10:05:00Z') },
          { id: 'first', status: 'enriched', createdAt: at('2026-08-01T10:00:00Z') },
          { id: 'third', status: 'analyzing', createdAt: at('2026-08-01T10:10:00Z') },
        ],
      }),
    );
    expect(out).toBe('first');
  });

  it('skips an older entry that is not enriched yet', () => {
    const out = firstCompletionHandoff(
      input({
        entries: [
          { id: 'older-pending', status: 'analyzing', createdAt: at('2026-08-01T09:00:00Z') },
          { id: 'newer-done', status: 'enriched', createdAt: at('2026-08-01T10:00:00Z') },
        ],
      }),
    );
    expect(out).toBe('newer-done');
  });

  it('fires on the first SUCCESS even when an earlier attempt failed', () => {
    // The flag burns on completion, not on attempt. A failure teaches nothing about what
    // the app does, so the moment is still owed.
    const out = firstCompletionHandoff(
      input({
        entries: [
          { id: 'failed-first', status: 'failed', createdAt: at('2026-08-01T09:00:00Z') },
          { id: 'worked', status: 'enriched', createdAt: at('2026-08-01T10:00:00Z') },
        ],
      }),
    );
    expect(out).toBe('worked');
  });

  it('sorts an undated row last rather than throwing', () => {
    // An optimistic placeholder can briefly lack createdAt, and it is never the one we mean.
    const out = firstCompletionHandoff(
      input({
        entries: [
          { id: 'undated', status: 'enriched' },
          { id: 'dated', status: 'enriched', createdAt: at('2026-08-01T10:00:00Z') },
        ],
      }),
    );
    expect(out).toBe('dated');
  });

  it('still returns the undated entry when it is the only one', () => {
    expect(firstCompletionHandoff(input({ entries: [{ id: 'solo', status: 'enriched' }] }))).toBe('solo');
  });

  it('sorts undated last whichever side of the comparison it lands on', () => {
    // The reduce compares candidate against incumbent, so an undated row reaching the
    // accumulator exercises a different branch than one arriving as the candidate. Both
    // orderings must pick the dated entry.
    const dated = { id: 'dated', status: 'enriched', createdAt: at('2026-08-01T10:00:00Z') };
    const undated = { id: 'undated', status: 'enriched' };
    expect(firstCompletionHandoff(input({ entries: [undated, dated] }))).toBe('dated');
    expect(firstCompletionHandoff(input({ entries: [dated, undated] }))).toBe('dated');
  });

  it('treats an entry with no status at all as not enriched', () => {
    // A row can reach the feed before any status is known; it must not be mistaken for done.
    expect(firstCompletionHandoff(input({ entries: [{ id: 'bare' }] }))).toBeNull();
  });

  it('falls back to the entry row when there is no live status for it', () => {
    const out = firstCompletionHandoff(
      input({
        entries: [{ id: 'a', status: 'enriched', createdAt: at('2026-08-01T10:00:00Z') }],
        liveStatuses: { other: { status: 'analyzing' } },
      }),
    );
    expect(out).toBe('a');
  });

  it('ignores a live entry whose status field is absent', () => {
    // `liveStatuses[id]` can exist with no status yet; that must fall through to the row
    // rather than reading as enriched.
    const out = firstCompletionHandoff(
      input({
        entries: [{ id: 'a', status: 'analyzing', createdAt: at('2026-08-01T10:00:00Z') }],
        liveStatuses: { a: {} },
      }),
    );
    expect(out).toBeNull();
  });
});
