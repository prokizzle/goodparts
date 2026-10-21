import {
  DAY_MS,
  startOfLocalDay,
  formatLastEntryLabel,
  formatTodayLabel,
  mapEntriesForDisplay,
  filterEntries,
  pickInsight,
  formatDayHeaderTitle,
  journalEmptyPrompt,
  emptyPromptIcon,
  partitionJobs,
  type JournalEmptyPromptInput,
} from '../journalSelectors';
import { JournalEntry, Insight } from '../../../data/model';
import { PipelineJob } from '../../../data/pipeline';
import { JournalFilter } from '../types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: 'e1',
    transcript: 'hello',
    status: 'enriched',
    partsCount: 0,
    ...overrides,
  };
}

function makeInsight(overrides: Partial<Insight> = {}): Insight {
  return {
    id: 'i1',
    type: 'pattern',
    title: 'T',
    body: 'B',
    priority: 1,
    isRead: false,
    evidence: [],
    parts: [],
    ...overrides,
  };
}

function makeJob(overrides: Partial<PipelineJob> = {}): PipelineJob {
  return {
    id: 'j1',
    type: 'entry',
    title: 'Test job',
    state: 'running',
    stageIndex: 0,
    stageKey: 'received',
    stageProgress: 0,
    subIndex: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// DAY_MS
// ---------------------------------------------------------------------------

describe('DAY_MS', () => {
  it('equals 86400000 ms', () => {
    expect(DAY_MS).toBe(86_400_000);
  });
});

// ---------------------------------------------------------------------------
// startOfLocalDay
// ---------------------------------------------------------------------------

describe('startOfLocalDay', () => {
  it('returns UTC midnight for the local date', () => {
    const d = new Date(2024, 5, 10, 14, 30); // June 10 2024, 2:30 PM local
    const result = startOfLocalDay(d);
    expect(result).toBe(Date.UTC(2024, 5, 10));
  });

  it('two calls on the same day return the same value', () => {
    const a = new Date(2024, 0, 15, 8, 0);
    const b = new Date(2024, 0, 15, 23, 59);
    expect(startOfLocalDay(a)).toBe(startOfLocalDay(b));
  });

  it('consecutive days differ by exactly DAY_MS', () => {
    const day1 = startOfLocalDay(new Date(2024, 0, 15));
    const day2 = startOfLocalDay(new Date(2024, 0, 16));
    expect(day2 - day1).toBe(DAY_MS);
  });
});

// ---------------------------------------------------------------------------
// formatLastEntryLabel
// ---------------------------------------------------------------------------

describe('formatLastEntryLabel', () => {
  it('returns undefined when no date provided', () => {
    expect(formatLastEntryLabel(undefined)).toBeUndefined();
  });

  it('returns "last entry today" for today', () => {
    expect(formatLastEntryLabel(new Date())).toBe('last entry today');
  });

  it('returns "last entry yesterday" for yesterday', () => {
    const yesterday = new Date(Date.now() - DAY_MS);
    expect(formatLastEntryLabel(yesterday)).toBe('last entry yesterday');
  });

  it('returns "last entry N days ago" for 2-6 days', () => {
    const threeDaysAgo = new Date(Date.now() - 3 * DAY_MS);
    const label = formatLastEntryLabel(threeDaysAgo);
    expect(label).toMatch(/^last entry \d days ago$/);
  });

  it('returns a formatted date for 7+ days ago', () => {
    const tenDaysAgo = new Date(Date.now() - 10 * DAY_MS);
    const label = formatLastEntryLabel(tenDaysAgo);
    expect(label).toMatch(/^last entry [A-Z][a-z]+ \d+$/);
  });
});

// ---------------------------------------------------------------------------
// formatTodayLabel
// ---------------------------------------------------------------------------

describe('formatTodayLabel', () => {
  it('replaces the comma with " ·"', () => {
    const label = formatTodayLabel(new Date(2024, 5, 10)); // Monday June 10
    expect(label).not.toContain(',');
    expect(label).toContain(' ·');
  });

  it('includes the weekday, month, and day', () => {
    const label = formatTodayLabel(new Date(2024, 5, 10));
    // "Monday · June 10"
    expect(label).toMatch(/June/);
    expect(label).toMatch(/10/);
    expect(label).toMatch(/Monday/);
  });

  it('defaults to current date when no argument given', () => {
    const label = formatTodayLabel();
    expect(typeof label).toBe('string');
    expect(label.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// mapEntriesForDisplay
// ---------------------------------------------------------------------------

describe('mapEntriesForDisplay', () => {
  it('returns an empty array when store is empty (no demo fallback)', () => {
    expect(mapEntriesForDisplay([])).toEqual([]);
  });

  it('maps store entries to display shape', () => {
    const storeEntry = {
      id: 's1',
      transcript: 'hello world',
      status: 'enriched',
      title: 'Quiet Morning',
      partsCount: 2,
      parts: [{ name: 'Manager', roleCategory: 'manager' }],
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-02'),
      analysis: { summary: 'test' },
      analysisError: undefined,
    };
    const result = mapEntriesForDisplay([storeEntry]);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('s1');
    expect(result[0].title).toBe('Quiet Morning');
    expect(result[0].transcript).toBe('hello world');
    expect(result[0].status).toBe('enriched');
    expect(result[0].partsCount).toBe(2);
    expect(result[0].parts).toEqual([{ name: 'Manager', roleCategory: 'manager' }]);
    expect(result[0].createdAt).toEqual(new Date('2024-01-01'));
  });

  it('defaults transcript to empty string when missing', () => {
    const result = mapEntriesForDisplay([{ id: 'x' }]);
    expect(result[0].transcript).toBe('');
  });

  it('defaults status to "unknown" when missing', () => {
    const result = mapEntriesForDisplay([{ id: 'x' }]);
    expect(result[0].status).toBe('unknown');
  });

  it('defaults partsCount to 0 when missing', () => {
    const result = mapEntriesForDisplay([{ id: 'x' }]);
    expect(result[0].partsCount).toBe(0);
  });

  it('carries an import’s provenance and its own date, so the card can tell it from a take (GOO-784)', () => {
    const occurredAt = new Date('2023-04-05T12:00:00Z');
    const [imported, take] = mapEntriesForDisplay([
      { id: 'i', source: 'import', occurredAt },
      { id: 't', source: 'take' },
    ]);
    expect(imported.source).toBe('import');
    expect(imported.occurredAt).toBe(occurredAt);
    expect(take.source).toBe('take');
    expect(take).not.toHaveProperty('occurredAt');
    expect(mapEntriesForDisplay([{ id: 'x' }])[0]).not.toHaveProperty('source');
  });
});

// ---------------------------------------------------------------------------
// filterEntries
// ---------------------------------------------------------------------------

describe('filterEntries', () => {
  const entries: JournalEntry[] = [
    makeEntry({ id: 'a', status: 'enriched', parts: [{ name: 'M', roleCategory: 'manager' }] }),
    makeEntry({ id: 'b', status: 'analyzing', parts: [] }),
    makeEntry({ id: 'c', status: 'failed', parts: [] }),
    makeEntry({ id: 'd', status: 'enriched', parts: [{ name: 'E', roleCategory: 'exile' }] }),
  ];

  it('returns all entries for filter "all"', () => {
    expect(filterEntries(entries, 'all')).toHaveLength(4);
  });

  it('filters by role category (manager)', () => {
    const result = filterEntries(entries, 'manager');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('a');
  });

  it('filters by role category (exile)', () => {
    const result = filterEntries(entries, 'exile');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('d');
  });

  it('returns empty array when no entries match role filter', () => {
    const result = filterEntries(entries, 'firefighter');
    expect(result).toHaveLength(0);
  });

  it('handles entry with undefined parts gracefully', () => {
    const withUndefinedParts = [makeEntry({ id: 'z', status: 'enriched', parts: undefined })];
    const result = filterEntries(withUndefinedParts, 'manager');
    expect(result).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// pickInsight
// ---------------------------------------------------------------------------

describe('pickInsight', () => {
  it('returns undefined when storeInsights is empty (no demo fallback)', () => {
    expect(pickInsight([])).toBeUndefined();
  });

  it('returns highest-priority live insight', () => {
    const live = [
      makeInsight({ id: 'low', priority: 1 }),
      makeInsight({ id: 'high', priority: 9 }),
      makeInsight({ id: 'mid', priority: 5 }),
    ];
    expect(pickInsight(live)!.id).toBe('high');
  });

  // The bug this fixes. Sorting on priority alone showed the same insight forever: the
  // highest-priority one wins every render, so a user who had read it saw it again on
  // every launch while newer insights piled up unseen. Production had 18 insights and
  // the card could only ever surface one.
  it('prefers an unread insight over a higher-priority read one', () => {
    const live = [
      makeInsight({ id: 'read-high', priority: 9, isRead: true }),
      makeInsight({ id: 'unread-low', priority: 1, isRead: false }),
    ];
    expect(pickInsight(live)!.id).toBe('unread-low');
  });

  it('still ranks by priority among the unread', () => {
    const live = [
      makeInsight({ id: 'unread-low', priority: 1 }),
      makeInsight({ id: 'unread-high', priority: 8 }),
      makeInsight({ id: 'read-top', priority: 9, isRead: true }),
    ];
    expect(pickInsight(live)!.id).toBe('unread-high');
  });

  // The card is a standing feature of the feed. Making it vanish the moment someone
  // catches up would read as breakage, not as an inbox emptying.
  it('falls back to the highest-priority read insight once everything is read', () => {
    const live = [
      makeInsight({ id: 'a', priority: 2, isRead: true }),
      makeInsight({ id: 'b', priority: 7, isRead: true }),
    ];
    expect(pickInsight(live)!.id).toBe('b');
  });

  it('does not mutate the storeInsights array', () => {
    const live = [
      makeInsight({ id: 'a', priority: 3 }),
      makeInsight({ id: 'b', priority: 7 }),
    ];
    const original = [...live];
    pickInsight(live);
    expect(live).toEqual(original);
  });
});

// ---------------------------------------------------------------------------
// formatDayHeaderTitle
// ---------------------------------------------------------------------------

describe('formatDayHeaderTitle', () => {
  // History is the whole journal; "Recent" is home's strip of the newest three.
  it('returns "All" for "all", not "Recent"', () => {
    expect(formatDayHeaderTitle('all')).toBe('All');
  });

  it('returns the ROLE_LABELS label for a known role key', () => {
    expect(formatDayHeaderTitle('manager')).toBe('Manager');
    expect(formatDayHeaderTitle('exile')).toBe('Exile');
    expect(formatDayHeaderTitle('firefighter')).toBe('Firefighter');
    expect(formatDayHeaderTitle('protector')).toBe('Protector');
    expect(formatDayHeaderTitle('unknown')).toBe('Unsettled');
  });

  it('falls back to the raw filter string for an unrecognized value', () => {
    // Cast to bypass TypeScript — exercises the `?? filter` branch
    expect(formatDayHeaderTitle('unrecognized' as JournalFilter)).toBe('unrecognized');
  });
});

// ---------------------------------------------------------------------------
// partitionJobs
// ---------------------------------------------------------------------------

describe('partitionJobs', () => {
  it('returns empty arrays and zero counts for empty input', () => {
    const result = partitionJobs([]);
    expect(result.inFlight).toHaveLength(0);
    expect(result.failedCount).toBe(0);
    expect(result.activityCount).toBe(0);
  });

  it('includes running, queued, and paused jobs in inFlight', () => {
    const jobs = [
      makeJob({ id: '1', state: 'running' }),
      makeJob({ id: '2', state: 'queued' }),
      makeJob({ id: '3', state: 'paused' }),
      makeJob({ id: '4', state: 'done' }),
      makeJob({ id: '5', state: 'failed' }),
    ];
    const result = partitionJobs(jobs);
    expect(result.inFlight).toHaveLength(3);
    expect(result.inFlight.map((j) => j.id)).toEqual(['1', '2', '3']);
  });

  it('counts failed jobs correctly', () => {
    const jobs = [
      makeJob({ id: '1', state: 'failed' }),
      makeJob({ id: '2', state: 'failed' }),
      makeJob({ id: '3', state: 'running' }),
    ];
    const result = partitionJobs(jobs);
    expect(result.failedCount).toBe(2);
  });

  it('sets activityCount to inFlight.length + failedCount', () => {
    const jobs = [
      makeJob({ id: '1', state: 'running' }),
      makeJob({ id: '2', state: 'queued' }),
      makeJob({ id: '3', state: 'failed' }),
      makeJob({ id: '4', state: 'done' }),
    ];
    const result = partitionJobs(jobs);
    expect(result.activityCount).toBe(3); // 2 inFlight + 1 failed
  });

  it('does not include done jobs in inFlight or failedCount', () => {
    const jobs = [makeJob({ id: '1', state: 'done' })];
    const result = partitionJobs(jobs);
    expect(result.inFlight).toHaveLength(0);
    expect(result.failedCount).toBe(0);
    expect(result.activityCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// journalEmptyPrompt
// ---------------------------------------------------------------------------

describe('journalEmptyPrompt', () => {
  // An empty journal on home, with nothing pending, loading or failed. Each case overrides what it
  // is about, and leaves sessionUnreadable and surface out unless it is about them.
  const BASE = {
    entryCount: 0,
    pendingActiveCount: 0,
    pendingFailedCount: 0,
    isLoading: false,
    loadError: null,
  } satisfies JournalEmptyPromptInput;

  it('invites a first recording when there is nothing at all', () => {
    expect(journalEmptyPrompt(BASE)).toEqual({
      text: "Nothing here yet. Speak when you're ready.",
      action: 'record',
    });
  });

  it('points at the peek instead of inviting a duplicate while the first take runs', () => {
    const prompt = journalEmptyPrompt({ ...BASE, pendingActiveCount: 1 });
    expect(prompt.text).toBe("Your first entry is on its way. See the panel up top.");
    expect(prompt.action).toBe('none');
  });

  it('does not promise a failed first take is on its way', () => {
    const prompt = journalEmptyPrompt({ ...BASE, pendingFailedCount: 1 });
    expect(prompt.text).toBe('Your first entry needs you. See the panel up top.');
    expect(prompt.action).toBe('none');
  });

  it('ranks a failure above a running take, matching the peek', () => {
    expect(journalEmptyPrompt({ ...BASE, pendingActiveCount: 1, pendingFailedCount: 1 }).text).toBe(
      'Your first entry needs you. See the panel up top.',
    );
  });

  it('blames the filter, not an empty journal, once entries exist', () => {
    expect(journalEmptyPrompt({ ...BASE, entryCount: 3 })).toEqual({
      text: 'No entries match this filter.',
      action: 'clear-filter',
    });
  });

  it('still blames the filter when entries exist and a take is pending', () => {
    expect(journalEmptyPrompt({ ...BASE, entryCount: 3, pendingActiveCount: 1, pendingFailedCount: 1 }).action).toBe(
      'clear-filter',
    );
  });

  // GOO-441 AC: a returning user's cold start (entries not yet loaded) must NEVER
  // read as first-run — inviting a recording from someone with a full journal.
  it('shows loading, never the first-run invitation, while the fetch is in flight', () => {
    const prompt = journalEmptyPrompt({ ...BASE, isLoading: true });
    expect(prompt).toEqual({ text: 'Gathering your journal…', action: 'none' });
    expect(prompt.text).not.toBe("Nothing here yet. Speak when you're ready.");
    expect(prompt.action).not.toBe('record');
  });

  // GOO-441 AC: a failed fetch is visibly different from an empty account and
  // offers retry — no more network failures masquerading as first-run.
  it('shows a warm error with retry after a failed fetch, distinct from empty', () => {
    const prompt = journalEmptyPrompt({ ...BASE, loadError: 'TypeError: Network request failed' });
    expect(prompt).toEqual({
      text: "Couldn't reach your journal. Tap to try again.",
      action: 'retry',
    });
    expect(prompt.text).not.toBe("Nothing here yet. Speak when you're ready.");
  });

  it('shows loading, not the stale error, while a retry is in flight', () => {
    // Both signals set: loadAll flips isLoading true before it clears error, so
    // this is exactly the tap-to-retry window — it must read as progress.
    expect(journalEmptyPrompt({ ...BASE, isLoading: true, loadError: 'TypeError: Network request failed' })).toEqual({
      text: 'Gathering your journal…',
      action: 'none',
    });
  });

  it('ranks loading above the pending-take cases', () => {
    // A reload can be in flight while a take is pending; the feed's own state
    // (entries loading) wins — the peek panel already narrates the take.
    expect(journalEmptyPrompt({ ...BASE, pendingActiveCount: 1, pendingFailedCount: 1, isLoading: true }).text).toBe(
      'Gathering your journal…',
    );
  });

  // GOO-535: a session this device cannot decrypt is not a network failure, and after
  // enough launches the user is offered a way out as a second, separate control.
  describe('an unreadable session', () => {
    const unreadable = "Couldn't open your journal on this device. Tap to try again.";
    const failedBootstrap = { ...BASE, loadError: 'SessionUnreadableError: x' };

    it('says so, with retry, and withholds the fresh start below the threshold', () => {
      expect(journalEmptyPrompt({ ...failedBootstrap, sessionUnreadable: { offerFreshStart: false } })).toEqual({
        text: unreadable,
        action: 'retry',
      });
    });

    it('offers the fresh start as a secondary action once the threshold is reached', () => {
      expect(journalEmptyPrompt({ ...failedBootstrap, sessionUnreadable: { offerFreshStart: true } })).toEqual({
        text: unreadable,
        action: 'retry',
        secondary: 'start-fresh',
      });
    });

    it('reads as progress while a retry or fresh start is in flight', () => {
      expect(journalEmptyPrompt({ ...BASE, isLoading: true, sessionUnreadable: { offerFreshStart: true } })).toEqual({
        text: 'Gathering your journal…',
        action: 'none',
      });
    });

    it('never offers it without a failed bootstrap behind it', () => {
      expect(journalEmptyPrompt({ ...BASE, sessionUnreadable: { offerFreshStart: true } })).toEqual({
        text: "Nothing here yet. Speak when you're ready.",
        action: 'record',
      });
      expect(
        journalEmptyPrompt({ ...BASE, entryCount: 3, loadError: 'x', sessionUnreadable: { offerFreshStart: true } }),
      ).toEqual({
        text: 'No entries match this filter.',
        action: 'clear-filter',
      });
    });

    it('keeps the network wording for any other failure', () => {
      expect(journalEmptyPrompt({ ...BASE, loadError: 'boom', sessionUnreadable: null }).text).toBe(
        "Couldn't reach your journal. Tap to try again.",
      );
    });
  });

  // GOO-1160: bootstraps in a row sent requests and heard nothing back.
  it('says the network is the problem once Supabase is unreachable, keeping the retry tap', () => {
    expect(journalEmptyPrompt({ ...BASE, loadError: 'x', supabaseUnreachable: true })).toEqual({
      text: "We can't reach GoodParts right now. Your network may be blocking it. Tap to try again.",
      action: 'retry',
    });
    // Only with an error standing: a retry in flight reads as progress, and an unreadable session
    // is its own state, not a network one.
    expect(journalEmptyPrompt({ ...BASE, isLoading: true, loadError: 'x', supabaseUnreachable: true }).action).toBe('none');
    expect(journalEmptyPrompt({ ...BASE, loadError: null, supabaseUnreachable: true }).action).toBe('record');
    expect(
      journalEmptyPrompt({ ...BASE, loadError: 'x', sessionUnreadable: { offerFreshStart: false }, supabaseUnreachable: true }).text,
    ).toBe("Couldn't open your journal on this device. Tap to try again.");
    expect(journalEmptyPrompt({ ...BASE, loadError: 'x', supabaseUnreachable: true, surface: 'history' }).text).toBe(
      "We can't reach GoodParts right now. Your network may be blocking it. Tap to try again.",
    );
  });

  it('ranks the load error above the pending-take cases', () => {
    expect(journalEmptyPrompt({ ...BASE, pendingActiveCount: 1, pendingFailedCount: 1, loadError: 'boom' }).action).toBe(
      'retry',
    );
  });

  // History has no record control and no top bar, so the panel a pending take lives in is not
  // "up top" there. Its copy of the empty state keeps every state and action but points at neither.
  describe("on History", () => {
    const history = { ...BASE, surface: 'history' } satisfies JournalEmptyPromptInput;

    it('does not invite a recording History cannot start', () => {
      expect(journalEmptyPrompt(history)).toEqual({
        text: 'Nothing here yet. Your entries will show up here.',
        action: 'none',
      });
    });

    it('does not point at a panel History does not have', () => {
      expect(journalEmptyPrompt({ ...history, pendingActiveCount: 1 })).toEqual({
        text: 'Your first entry is on its way.',
        action: 'none',
      });
      expect(journalEmptyPrompt({ ...history, pendingFailedCount: 1 })).toEqual({
        text: 'Your first entry needs you. Go back to the home tab to see it.',
        action: 'none',
      });
      expect(journalEmptyPrompt({ ...history, pendingActiveCount: 1, pendingFailedCount: 1 }).text).toBe(
        'Your first entry needs you. Go back to the home tab to see it.',
      );
    });

    it('keeps the filter, loading, error and unreadable-session states as they are', () => {
      const cases: JournalEmptyPromptInput[] = [
        { ...BASE, entryCount: 3 },
        { ...BASE, isLoading: true },
        { ...BASE, loadError: 'boom' },
        { ...BASE, loadError: 'SessionUnreadableError: x', sessionUnreadable: { offerFreshStart: true } },
      ];
      for (const input of cases) {
        expect(journalEmptyPrompt({ ...input, surface: 'history' })).toEqual(journalEmptyPrompt(input));
      }
    });

    it('leaves home as it was', () => {
      expect(journalEmptyPrompt({ ...BASE, surface: 'home' })).toEqual(journalEmptyPrompt(BASE));
    });
  });

  it('still blames the filter when entries exist, even mid-load or after an error', () => {
    // Entries exist, so the feed shows them — this prompt only renders because
    // the filter emptied the list, and that stays true through loads and errors.
    expect(journalEmptyPrompt({ ...BASE, entryCount: 3, isLoading: true }).action).toBe('clear-filter');
    expect(journalEmptyPrompt({ ...BASE, entryCount: 3, loadError: 'boom' }).action).toBe('clear-filter');
  });
});

// GOO-726: the mic in the empty prompt's frame is the record control's glyph. Anywhere a tap on
// the prompt would not start a take, it would draw a control that is not there.
describe('emptyPromptIcon', () => {
  const ACTIONS = ['record', 'clear-filter', 'retry', 'none'] as const;

  // Home with the mic granted and no take in flight. A pending first take, failed or on its way,
  // has the action none there, so it wears the book as well.
  it('shows the mic only on a record prompt that can record now', () => {
    expect(ACTIONS.map((action) => emptyPromptIcon(action, true))).toEqual(['mic', 'book', 'refresh', 'book']);
  });

  // History, and home without mic access or during a take.
  it('never shows the mic where a tap cannot record', () => {
    expect(ACTIONS.map((action) => emptyPromptIcon(action, false))).toEqual(['book', 'book', 'refresh', 'book']);
  });
});
