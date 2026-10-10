import { entryDeleteStoreEffect, withoutDeletedEntry } from '../entryDeleteUpdate';
import type { FSEntry, FSInsight } from '../journalStoreTypes';

const entry = (id: string) => ({ id }) as FSEntry;
const insight = (id: string, overrides: Partial<FSInsight> = {}) =>
  ({ id, type: 'pattern', title: 't', body: 'b', icon: 'i', priority: 1, isRead: false, evidence: [], parts: [], ...overrides }) as FSInsight;

describe('withoutDeletedEntry', () => {
  it('drops the entry, its id, its pipeline state and every insight that cites it', () => {
    const state = {
      entries: [entry('entry-1'), entry('entry-2')],
      entryIds: ['entry-1', 'entry-2'],
      insights: [
        insight('by-evidence', { evidence: [{ id: 'entry-1' }] }),
        insight('by-token', { body: 'As you said [entry:entry-1].' }),
        insight('by-detail-token', { detailBody: 'See [entry:entry-1]' }),
        insight('other', { evidence: [{ id: 'entry-2' }], body: '[entry:entry-2]' }),
      ],
      pipelineStatuses: { 'entry-1': { status: 'enriched' }, 'entry-2': { status: 'enriched' } } as never,
      pipelineErrors: { 'entry-1': 'x' },
      detachedEntries: { 'entry-1': entry('entry-1'), 'entry-3': entry('entry-3') },
    };
    const next = withoutDeletedEntry(state, 'entry-1');
    // GOO-1047 holds an entry opened outside the feed apart; a deleted one must not stay there, or
    // reopening it would show the deleted entry without reading it again.
    expect(Object.keys(next.detachedEntries)).toEqual(['entry-3']);
    expect(next.entries.map((e) => e.id)).toEqual(['entry-2']);
    expect(next.entryIds).toEqual(['entry-2']);
    expect(next.insights.map((i) => i.id)).toEqual(['other']);
    expect(Object.keys(next.pipelineStatuses)).toEqual(['entry-2']);
    expect(next.pipelineErrors).toEqual({});
    // A new state, never the old one edited.
    expect(state.entries).toHaveLength(2);
    expect(state.pipelineErrors).toEqual({ 'entry-1': 'x' });
  });

  it('keeps the same record when there was nothing to drop', () => {
    const pipelineErrors = { 'entry-2': 'x' };
    const next = withoutDeletedEntry(
      { entries: [], entryIds: [], insights: [], pipelineStatuses: {}, pipelineErrors, detachedEntries: {} },
      'entry-1',
    );
    expect(next.pipelineErrors).toBe(pipelineErrors);
  });
});

describe('entryDeleteStoreEffect', () => {
  const answer = { entryId: 'entry-1', outcome: 'kept' as const, refusal: null, artifacts: [] };

  it('drops the entry only after a confirmed delete, and reloads after it', () => {
    expect(entryDeleteStoreEffect({ kind: 'deleted', answer, localKept: 0 })).toEqual({ drop: true, reload: true });
  });

  it('reloads without dropping when nothing confirmed the delete', () => {
    expect(entryDeleteStoreEffect({ kind: 'unknown' })).toEqual({ drop: false, reload: true });
  });

  // GOO-1040: a kept entry keeps its stamp, which the reload reads (deletingAt), so the screen can
  // offer the delete again after a reinstatement.
  it('reloads a kept entry either way', () => {
    expect(entryDeleteStoreEffect({ kind: 'kept', answer, recordingRemoved: true })).toEqual({ drop: false, reload: true });
    expect(entryDeleteStoreEffect({ kind: 'kept', answer, recordingRemoved: false })).toEqual({ drop: false, reload: true });
  });

  it('reloads a refused entry only when its recording was removed', () => {
    expect(entryDeleteStoreEffect({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: true })).toEqual({
      drop: false,
      reload: true,
    });
    expect(entryDeleteStoreEffect({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: false })).toEqual({
      drop: false,
      reload: false,
    });
  });

  // cancel_entry_delete can fail a parked take whose recording is missing (audio_missing) even when
  // this phone removed nothing, so a refusal that cleared the stamp reloads too.
  it('reloads a refused entry whose stamp the flow cleared', () => {
    expect(
      entryDeleteStoreEffect({ kind: 'refused', refusal: 'delete_not_begun', recordingRemoved: false, stampCleared: true }),
    ).toEqual({ drop: false, reload: true });
  });

  // GOO-1040 review: the row is gone (or was never this account's) even when verify could not say
  // so, and the journal does not reload on focus, so the feed would keep showing it.
  it('reloads an entry begin says is already deleted or not found', () => {
    for (const refusal of ['entry_already_deleted', 'entry_not_found']) {
      expect(entryDeleteStoreEffect({ kind: 'refused', refusal, recordingRemoved: false })).toEqual({
        drop: false,
        reload: true,
      });
    }
  });

  it('touches nothing when the database has no delete RPCs', () => {
    expect(entryDeleteStoreEffect({ kind: 'unavailable' })).toEqual({ drop: false, reload: false });
  });

  // GOO-1040 review: a remove that threw may still have landed, and the cancel may then have failed
  // the parked take as audio_missing, so the screen must not keep showing the entry as it was.
  it('reloads after a delete that never started, since its recording may be gone', () => {
    expect(entryDeleteStoreEffect({ kind: 'not_started' })).toEqual({ drop: false, reload: true });
  });
});
