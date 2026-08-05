import {
  endedCountFor,
  liveActivityContent,
  STALE_WINDOW_MS,
  TERMINAL_DISMISS_FAILED_MS,
  TERMINAL_DISMISS_MS,
  terminalDismissAt,
  type LiveActivityContent,
} from '../liveActivityState';

const NOW = 1_800_000_000_000;

describe('liveActivityContent', () => {
  it('names a single in-flight entry without pluralising', () => {
    const c = liveActivityContent(1, 0.25, NOW, 0, 0);
    expect(c.label).toBe('Working on your entry');
    expect(c.isTerminal).toBe(false);
  });

  it('counts several in-flight entries', () => {
    expect(liveActivityContent(3, 0.5, NOW, 0, 0).label).toBe('Working on 3 entries');
  });

  it('reports a single finished entry', () => {
    const c = liveActivityContent(0, 0.4, NOW, 1, 0);
    expect(c.label).toBe('Your entry is ready');
    expect(c.isTerminal).toBe(true);
  });

  it('reports several finished entries', () => {
    expect(liveActivityContent(0, 0.4, NOW, 2, 0).label).toBe('Your entries are ready');
  });

  it('reports a single failed entry as needing attention, not ready', () => {
    expect(liveActivityContent(0, 0.4, NOW, 1, 1).label).toBe('Your entry needs attention');
  });

  it('reports several failed entries as needing attention, plural', () => {
    expect(liveActivityContent(0, 0.4, NOW, 3, 2).label).toBe('Your entries need attention');
  });

  it('lets a failure win over a success in the same batch', () => {
    // Two entries ended: one succeeded, one failed. The whole batch must read as
    // needing attention, never as ready, even though most of it succeeded.
    expect(liveActivityContent(0, 0.4, NOW, 2, 1).label).toBe('Your entries need attention');
  });

  it('treats a zero ended count as the singular ending, not the plural', () => {
    // Reachable when the bridge ends an activity it did not see start.
    expect(liveActivityContent(0, 0, NOW, 0, 0).label).toBe('Your entry is ready');
  });

  it('treats a zero ended count with a failure as the singular attention label', () => {
    expect(liveActivityContent(0, 0, NOW, 0, 1).label).toBe('Your entry needs attention');
  });

  it('treats a negative in-flight count as terminal rather than rendering nonsense', () => {
    const c = liveActivityContent(-1, 0.5, NOW, 1, 0);
    expect(c.isTerminal).toBe(true);
    expect(c.label).toBe('Your entry is ready');
  });

  it('fills the bar completely once terminal, whatever progress was passed', () => {
    expect(liveActivityContent(0, 0.13, NOW, 1, 0).progress).toBe(1);
  });

  it('clamps progress below zero', () => {
    expect(liveActivityContent(1, -0.5, NOW, 0, 0).progress).toBe(0);
  });

  it('clamps progress above one', () => {
    expect(liveActivityContent(1, 1.5, NOW, 0, 0).progress).toBe(1);
  });

  it('passes ordinary progress through untouched', () => {
    expect(liveActivityContent(1, 0.375, NOW, 0, 0).progress).toBe(0.375);
  });

  it('derives staleAt from the injected clock', () => {
    expect(liveActivityContent(1, 0.5, NOW, 0, 0).staleAt).toBe(NOW + STALE_WINDOW_MS);
  });

  it('pins the stale window to fifteen minutes', () => {
    // Part 1 has no push path, so this must exceed a whole pipeline run, not a
    // gap between stages. Pinned so shortening it is a deliberate edit.
    // NOTE: expo-widgets@57.0.3 cannot apply this value (see liveActivityState.ts);
    // it is still pinned so shortening it stays a deliberate, reviewed edit.
    expect(STALE_WINDOW_MS).toBe(900_000);
  });

  it('never leaks stage vocabulary into any label', () => {
    const banned = ['part', 'Part', 'transcri', 'Transcri', 'mood', 'person'];
    const labels: LiveActivityContent[] = [
      liveActivityContent(1, 0.5, NOW, 0, 0),
      liveActivityContent(4, 0.5, NOW, 0, 0),
      liveActivityContent(0, 1, NOW, 1, 0),
      liveActivityContent(0, 1, NOW, 3, 0),
      liveActivityContent(0, 1, NOW, 1, 1),
      liveActivityContent(0, 1, NOW, 3, 2),
    ];
    for (const c of labels) {
      for (const word of banned) expect(c.label).not.toContain(word);
    }
  });

  it('treats a NaN progress as zero while non-terminal', () => {
    const c = liveActivityContent(1, NaN, NOW, 0, 0);
    expect(c.progress).toBe(0);
    expect(c.isTerminal).toBe(false);
  });

  it('treats a NaN in-flight count as terminal with a real label', () => {
    const c = liveActivityContent(NaN, 0.5, NOW, 1, 0);
    expect(c.isTerminal).toBe(true);
    expect(c.label).toBe('Your entry is ready');
    expect(c.label).not.toContain('NaN');
  });
});

describe('endedCountFor', () => {
  it('is zero while work is still in flight', () => {
    expect(endedCountFor(2, 5, 3)).toBe(0);
  });

  it('uses the previous count during a normal run', () => {
    // Two entries were running and both finished; previousCount already saw them.
    expect(endedCountFor(0, 2, 0)).toBe(2);
  });

  it('does not double count a failure that already left the in-flight set', () => {
    // Two ran, both failed. previousCount is 2 and failedCount is 2, but only two
    // entries ended. Adding them would report four.
    expect(endedCountFor(0, 2, 2)).toBe(2);
  });

  it('does not double count a mixed batch', () => {
    // Two ran, one succeeded and one failed. Two ended, not three.
    expect(endedCountFor(0, 2, 1)).toBe(2);
  });

  it('falls back to the failure count on a cold start', () => {
    // This JS context never saw the work running, so previousCount is zero and
    // failedCount is the only witness that several entries ended.
    expect(endedCountFor(0, 0, 3)).toBe(3);
  });

  it('reports a single ended entry on a cold start with one failure', () => {
    expect(endedCountFor(0, 0, 1)).toBe(1);
  });

  it('is zero when nothing ran and nothing failed', () => {
    expect(endedCountFor(0, 0, 0)).toBe(0);
  });
});

describe('terminalDismissAt', () => {
  // GOO-350: 'default' left the finished card up for four hours; 'immediate' removes
  // it before the outcome can be read. The window is the resolution.

  it('clears a successful run well inside the four hours the default policy allowed', () => {
    const at = terminalDismissAt(NOW, 0);
    expect(at).toBeGreaterThan(NOW);
    expect(at - NOW).toBeLessThan(4 * 60 * 60 * 1000);
  });

  it('leaves a success up long enough to actually be read', () => {
    expect(terminalDismissAt(NOW, 0) - NOW).toBe(TERMINAL_DISMISS_MS);
  });

  it('gives a failure longer than a success, because it asks the user for something', () => {
    expect(terminalDismissAt(NOW, 1)).toBeGreaterThan(terminalDismissAt(NOW, 0));
  });

  it('treats any failure count the same, not proportionally', () => {
    expect(terminalDismissAt(NOW, 5)).toBe(terminalDismissAt(NOW, 1));
  });

  it('is relative to the passed clock, never a read one', () => {
    expect(terminalDismissAt(0, 0)).toBe(TERMINAL_DISMISS_MS);
  });
});

describe('liveActivityContent dismissAt', () => {

  it('carries the success window on a clean finish', () => {
    expect(liveActivityContent(0, 1, NOW, 1, 0).dismissAt).toBe(NOW + TERMINAL_DISMISS_MS);
  });

  it('carries the longer window when something failed', () => {
    expect(liveActivityContent(0, 1, NOW, 1, 1).dismissAt).toBe(NOW + TERMINAL_DISMISS_FAILED_MS);
  });
});
