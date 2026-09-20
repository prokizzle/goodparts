import {
  activityCounts,
  leadPendingTake,
  pendingPeekContent,
  pendingCounts,
  resolvePeekSurface,
} from '../peekSurfaceState';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';
import type { PipelineJob } from '../../../data/pipeline';

const take = (over: Partial<PendingTranscription> = {}): PendingTranscription => ({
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

describe('leadPendingTake', () => {
  it('returns null when there are no takes', () => {
    expect(leadPendingTake([])).toBeNull();
  });

  it('leads with a failed take over a running one, because only that one is blocked', () => {
    const lead = leadPendingTake([
      take({ jobId: 'running', createdAt: 9_000 }),
      take({ jobId: 'failed', createdAt: 1_000, status: 'failed' }),
    ]);
    expect(lead?.jobId).toBe('failed');
  });

  it('leads with the newest take within the same class', () => {
    const lead = leadPendingTake([
      take({ jobId: 'old', createdAt: 1_000 }),
      take({ jobId: 'new', createdAt: 9_000 }),
    ]);
    expect(lead?.jobId).toBe('new');
  });

  it('keeps a failed lead when a newer take is merely running', () => {
    const lead = leadPendingTake([
      take({ jobId: 'failed', createdAt: 1_000, status: 'failed' }),
      take({ jobId: 'running', createdAt: 9_000 }),
    ]);
    expect(lead?.jobId).toBe('failed');
  });

  it('leads with the newest failure when several have failed', () => {
    const lead = leadPendingTake([
      take({ jobId: 'f-old', createdAt: 1_000, status: 'failed' }),
      take({ jobId: 'f-new', createdAt: 5_000, status: 'failed' }),
    ]);
    expect(lead?.jobId).toBe('f-new');
  });

  it('treats an offline take as unblocked work, ranked with the running ones', () => {
    const lead = leadPendingTake([
      take({ jobId: 'offline', createdAt: 9_000, status: 'offline' }),
      take({ jobId: 'running', createdAt: 1_000 }),
    ]);
    expect(lead?.jobId).toBe('offline');
  });

  it('never mutates the list it is given', () => {
    const list = [take({ jobId: 'a', createdAt: 1 }), take({ jobId: 'b', createdAt: 9 })];
    leadPendingTake(list);
    expect(list.map((t) => t.jobId)).toEqual(['a', 'b']);
  });
});

describe('pendingPeekContent', () => {
  it('describes a transcribing take with no controls and no measurable progress', () => {
    const content = pendingPeekContent(take(), 0);
    expect(content.status).toBe('transcribing');
    expect(content.label).toBe('Transcribing your entry…');
    expect(content.detail).toBeUndefined();
    expect(content.indeterminate).toBe(true);
    expect(content.controls).toBe('none');
  });

  it('describes an offline take as saved and waiting, not as running', () => {
    const content = pendingPeekContent(take({ status: 'offline' }), 0);
    expect(content.label).toBe('Waiting for a connection');
    expect(content.detail).toBe("Saved. We'll transcribe this when you're back online.");
    expect(content.indeterminate).toBe(false);
    expect(content.controls).toBe('none');
  });

  it('offers retry and discard on a failure, the only path back from a failed take', () => {
    const content = pendingPeekContent(take({ status: 'failed', error: 'Model missing' }), 0);
    expect(content.label).toBe("Couldn't finish this entry");
    expect(content.detail).toBe('Model missing');
    expect(content.indeterminate).toBe(false);
    expect(content.controls).toBe('retry-discard');
  });

  it('falls back to reassuring copy when a failure carries no message', () => {
    const content = pendingPeekContent(take({ status: 'failed' }), 0);
    expect(content.detail).toBe('Something went wrong. Your recording is safe. Try again.');
  });

  it('carries the jobId so the controls can act on the right take', () => {
    expect(pendingPeekContent(take({ jobId: 'j9' }), 0).jobId).toBe('j9');
  });

  it('reports how many other takes are queued behind the lead', () => {
    expect(pendingPeekContent(take(), 2).extraCount).toBe(2);
  });
});

describe('pendingCounts', () => {
  it('counts nothing for an empty list', () => {
    expect(pendingCounts([])).toEqual({ activeCount: 0, failedCount: 0 });
  });

  it('counts transcribing and offline takes as active work, mirroring in-flight jobs', () => {
    const counts = pendingCounts([
      take({ jobId: 'a' }),
      take({ jobId: 'b', status: 'offline' }),
    ]);
    expect(counts).toEqual({ activeCount: 2, failedCount: 0 });
  });

  it('counts failed takes separately, so they can badge rather than spin', () => {
    const counts = pendingCounts([
      take({ jobId: 'a' }),
      take({ jobId: 'b', status: 'failed' }),
      take({ jobId: 'c', status: 'failed' }),
    ]);
    expect(counts).toEqual({ activeCount: 1, failedCount: 2 });
  });
});

describe('activityCounts', () => {
  it('reports nothing happening when neither kind of work exists', () => {
    expect(activityCounts({ inFlight: [], failedCount: 0 }, [])).toEqual({
      inFlightCount: 0,
      failedCount: 0,
      activityCount: 0,
    });
  });

  it('counts a transcribing take as in flight, so the ring spins with no job yet', () => {
    expect(activityCounts({ inFlight: [], failedCount: 0 }, [take()])).toEqual({
      inFlightCount: 1,
      failedCount: 0,
      activityCount: 1,
    });
  });

  it('adds pending takes to the pipeline jobs rather than replacing them', () => {
    const counts = activityCounts({ inFlight: [job()], failedCount: 1 }, [
      take({ jobId: 'a' }),
      take({ jobId: 'b', status: 'failed' }),
    ]);
    expect(counts).toEqual({ inFlightCount: 2, failedCount: 2, activityCount: 4 });
  });

  it('badges a failed take once its feed card is gone', () => {
    expect(activityCounts({ inFlight: [], failedCount: 0 }, [take({ status: 'failed' })])).toEqual({
      inFlightCount: 0,
      failedCount: 1,
      activityCount: 1,
    });
  });
});

describe('resolvePeekSurface', () => {
  it('shows nothing when there is no work at all', () => {
    expect(resolvePeekSurface({ pending: [], jobs: [], isRecording: false })).toEqual({
      kind: 'none',
    });
  });

  it('shows nothing while a take is recording, so one full-width surface exists at a time', () => {
    const surface = resolvePeekSurface({
      pending: [take()],
      jobs: [job()],
      isRecording: true,
    });
    expect(surface).toEqual({ kind: 'none' });
  });

  it('shows the pending take when one is transcribing', () => {
    const surface = resolvePeekSurface({ pending: [take()], jobs: [], isRecording: false });
    expect(surface.kind).toBe('pending');
    expect(surface.kind === 'pending' && surface.content.label).toBe('Transcribing your entry…');
  });

  it('ranks a pending take above pipeline jobs, which stay reachable in the drawer', () => {
    const surface = resolvePeekSurface({
      pending: [take()],
      jobs: [job()],
      isRecording: false,
    });
    expect(surface.kind).toBe('pending');
  });

  it('counts the takes queued behind the lead', () => {
    const surface = resolvePeekSurface({
      pending: [take({ jobId: 'a' }), take({ jobId: 'b' }), take({ jobId: 'c' })],
      jobs: [],
      isRecording: false,
    });
    expect(surface.kind === 'pending' && surface.content.extraCount).toBe(2);
  });

  it('falls back to the job summary when no take is pending', () => {
    const surface = resolvePeekSurface({
      pending: [],
      jobs: [job({ stageIndex: 2 })],
      isRecording: false,
    });
    expect(surface.kind).toBe('jobs');
    expect(surface.kind === 'jobs' && surface.summary.label).toBe('Tidying the words');
  });

  it('shows nothing when the only jobs have already finished', () => {
    const surface = resolvePeekSurface({ pending: [], jobs: [], isRecording: false });
    expect(surface.kind).toBe('none');
  });
});


describe('consent waiting', () => {
  it('offers consent without suggesting that transcription is running', () => {
    const waiting = take({ status: 'consent' });
    expect(pendingPeekContent(waiting, 0)).toMatchObject({
      label: 'Waiting for your OK to transcribe',
      controls: 'consent-discard',
      indeterminate: false,
    });
    expect(leadPendingTake([waiting, take({ createdAt: 2000 })])).toBe(waiting);
    expect(pendingCounts([waiting])).toEqual({ activeCount: 0, failedCount: 1 });
  });
});
