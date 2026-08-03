import { buildJournalFeed, type JournalFeedItem } from '../journalFeedItems';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';
import type { PipelineJob } from '../../../data/pipeline';

const card = (over: Partial<PendingTranscription> = {}): PendingTranscription => ({
  jobId: 'p1',
  durationSec: 12,
  promptId: null,
  createdAt: 1_000,
  status: 'transcribing',
  ...over,
});

const job = (over: Partial<PipelineJob> = {}): PipelineJob => ({
  id: 'e1',
  type: 'entry',
  title: 'Voice entry',
  state: 'running',
  stageIndex: 2,
  stageKey: 'cleaning',
  stageProgress: 0.5,
  subIndex: 0,
  ...over,
});

const entry = (id: string) => ({ id });

describe('buildJournalFeed', () => {
  it('returns an empty list when there is nothing at all', () => {
    expect(buildJournalFeed([], [], [])).toEqual([]);
  });

  it('puts pending cards above entries, newest pending first', () => {
    const feed = buildJournalFeed(
      [card({ jobId: 'old', createdAt: 1_000 }), card({ jobId: 'new', createdAt: 9_000 })],
      [entry('e1')],
      [],
    );
    expect(feed.map((i) => i.key)).toEqual(['pending:new', 'pending:old', 'entry:e1']);
  });

  it('preserves the incoming entry order exactly', () => {
    const feed = buildJournalFeed([], [entry('a'), entry('b'), entry('c')], []);
    expect(feed.map((i) => i.key)).toEqual(['entry:a', 'entry:b', 'entry:c']);
  });

  it('attaches an in-flight job to its entry by shared id instead of emitting a second row', () => {
    const feed = buildJournalFeed([], [entry('e1'), entry('e2')], [job({ id: 'e2' })]);
    expect(feed).toHaveLength(2);
    const e2 = feed.find((i) => i.key === 'entry:e2');
    expect(e2?.kind).toBe('entry');
    expect(e2?.kind === 'entry' && e2.job?.id).toBe('e2');
    const e1 = feed.find((i) => i.key === 'entry:e1');
    expect(e1?.kind === 'entry' && e1.job).toBeUndefined();
  });

  it('keeps the first job when two in-flight jobs share an entry id', () => {
    const feed = buildJournalFeed(
      [],
      [entry('e1')],
      [job({ id: 'e1', stageIndex: 1 }), job({ id: 'e1', stageIndex: 5 })],
    );
    const e1 = feed.find((i) => i.key === 'entry:e1');
    expect(e1?.kind === 'entry' && e1.job?.stageIndex).toBe(1);
  });

  it('drops an in-flight job whose entry is not in the list', () => {
    const feed = buildJournalFeed([], [entry('e1')], [job({ id: 'ghost' })]);
    expect(feed).toHaveLength(1);
    expect(feed[0].key).toBe('entry:e1');
  });

  it('keeps only transcribing, failed and offline pending cards', () => {
    const feed = buildJournalFeed(
      [
        card({ jobId: 't', status: 'transcribing' }),
        card({ jobId: 'f', status: 'failed', error: 'boom' }),
        card({ jobId: 'o', status: 'offline' }),
        { ...card({ jobId: 'x' }), status: 'done' as unknown as PendingTranscription['status'] },
      ],
      [],
      [],
    );
    expect(feed.map((i) => i.key).sort()).toEqual(['pending:f', 'pending:o', 'pending:t']);
  });

  it('de-duplicates pending cards sharing a jobId, keeping the first', () => {
    const first = card({ jobId: 'dup', durationSec: 1 });
    const feed = buildJournalFeed([first, card({ jobId: 'dup', durationSec: 99 })], [], []);
    expect(feed).toHaveLength(1);
    expect(feed[0].kind === 'pending' && feed[0].value.durationSec).toBe(1);
  });

  it('never mutates its inputs', () => {
    const pending = [card({ jobId: 'p1' })];
    const entries = [entry('e1')];
    const jobs = [job({ id: 'e1' })];
    buildJournalFeed(pending, entries, jobs);
    expect(pending).toHaveLength(1);
    expect(entries).toEqual([{ id: 'e1' }]);
    expect(jobs).toHaveLength(1);
  });

  it('is generic over the entry shape', () => {
    const feed: JournalFeedItem<{ id: string; title: string }>[] = buildJournalFeed(
      [],
      [{ id: 'e1', title: 'A hard call' }],
      [],
    );
    expect(feed[0].kind === 'entry' && feed[0].value.title).toBe('A hard call');
  });
});
