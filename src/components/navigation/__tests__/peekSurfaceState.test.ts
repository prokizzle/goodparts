import {
  TRANSCRIPT_TOO_SHORT_KEPT_MESSAGE,
  TRANSCRIPT_TOO_SHORT_MESSAGE,
  TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE,
} from '../../../services/transcriptAdmission';
import {
  activityCounts,
  leadPendingTake,
  peekActionSlots,
  pendingPeekContent,
  pendingCounts,
  resolvePeekSurface,
  thinTakePurge,
} from '../peekSurfaceState';
import { TRANSCRIPTION_PAUSED_DETAIL, TRANSCRIPTION_PAUSED_LABEL } from '../../../services/recordingFlowMessages';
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

  // GOO-1019: a take held while cloud transcription is switched off reads like an offline one,
  // with its own words, the copy Nick approved on 2026-10-10.
  it('describes a paused take as saved and held until transcription is back', () => {
    const content = pendingPeekContent(take({ status: 'paused' }), 0);
    expect(content.label).toBe('Transcription paused');
    expect(content.detail).toBe('Saved. We’ll transcribe this as soon as transcription is back.');
    expect(content.label).toBe(TRANSCRIPTION_PAUSED_LABEL);
    expect(content.detail).toBe(TRANSCRIPTION_PAUSED_DETAIL);
    expect(content.indeterminate).toBe(false);
    expect(content.controls).toBe('none');
  });

  it('counts a paused take as work that resumes on its own, never as needing the user', () => {
    expect(pendingCounts([take({ status: 'paused' })])).toEqual({ activeCount: 1, failedCount: 0, dismissibleCount: 0 });
  });

  it('shows a foreign take without account details and only offers discard', () => {
    const content = pendingPeekContent(take({ status: 'stranded' }), 0);
    expect(content.label).toBe('Recording saved on this device');
    expect(content.detail).toContain('unavailable to the current account');
    expect(content.controls).toBe('discard-only');
    expect(content.indeterminate).toBe(false);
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
    expect(pendingCounts([])).toEqual({ activeCount: 0, failedCount: 0, dismissibleCount: 0 });
  });

  it('counts transcribing and offline takes as active work, mirroring in-flight jobs', () => {
    const counts = pendingCounts([
      take({ jobId: 'a' }),
      take({ jobId: 'b', status: 'offline' }),
    ]);
    expect(counts).toEqual({ activeCount: 2, failedCount: 0, dismissibleCount: 0 });
  });

  it('counts failed takes separately, so they can badge rather than spin', () => {
    const counts = pendingCounts([
      take({ jobId: 'a' }),
      take({ jobId: 'b', status: 'failed' }),
      take({ jobId: 'c', status: 'failed' }),
    ]);
    expect(counts).toEqual({ activeCount: 1, failedCount: 2, dismissibleCount: 0 });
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
    // GOO-918: the card says the take is on the phone; its inline note explains and offers the
    // collection switch, so the card carries no second explanation.
    expect(pendingPeekContent(waiting, 0)).toEqual({
      jobId: waiting.jobId,
      status: 'consent',
      extraCount: 0,
      label: 'Saved on this phone, not sent',
      indeterminate: false,
      controls: 'consent-discard',
    });
    expect(leadPendingTake([waiting, take({ createdAt: 2000 })])).toBe(waiting);
    expect(pendingCounts([waiting])).toEqual({ activeCount: 0, failedCount: 1, dismissibleCount: 0 });
  });
});


it('gives purged short and empty takes a dismiss-only explanation', () => {
  expect(pendingPeekContent(take({ status: 'failed', error: TRANSCRIPT_TOO_SHORT_MESSAGE }), 0)).toMatchObject({
    label: 'Nothing to work with yet', detail: TRANSCRIPT_TOO_SHORT_MESSAGE,
    controls: 'dismiss', indeterminate: false,
  });
});

it('offers retry/discard when a thin take could not be fully purged', () => {
  // The dismiss-only state is keyed off the exact purged-take message. A take whose cleanup
  // did not finish is still on the device, so it must keep its recovery controls.
  const content = pendingPeekContent(
    { jobId: '1', status: 'failed', error: TRANSCRIPT_TOO_SHORT_KEPT_MESSAGE } as never,
    0,
  );
  expect(content.controls).toBe('retry-discard');
  expect(content.label).toBe("Couldn't finish this entry");
});

it('keeps Discard when a thin take lost its audio but kept its record', () => {
  // The audio is gone, so Retry could only fail — but the durable record survived, and
  // Discard is the only caller of discardTranscription. Offering dismiss here would retire
  // the card and strand that record in AsyncStorage, where it counts as a pending take and
  // replays on a later session.
  const content = pendingPeekContent(
    { jobId: '1', status: 'failed', error: TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE } as never,
    0,
  );
  expect(content.controls).toBe('discard-only');
  expect(content.label).toBe('Nothing to work with yet');
  expect(peekActionSlots(content.controls)).toEqual({ primary: null, showDiscard: true });
});

describe('thinTakePurge', () => {
  it('classifies a fully purged take as clean and a half-purged one as stuck', () => {
    expect(
      thinTakePurge({ jobId: '1', status: 'failed', error: TRANSCRIPT_TOO_SHORT_MESSAGE } as never),
    ).toBe('clean');
    expect(
      thinTakePurge({
        jobId: '1',
        status: 'failed',
        error: TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE,
      } as never),
    ).toBe('stuck');
  });

  it('classifies nothing for an ordinary failure or a take that has not failed', () => {
    expect(thinTakePurge(take({ status: 'failed', error: 'network down' }))).toBeNull();
    expect(
      thinTakePurge(take({ status: 'transcribing', error: TRANSCRIPT_TOO_SHORT_MESSAGE })),
    ).toBeNull();
  });
});

describe('peekActionSlots', () => {
  it('maps each controls value to the buttons it renders', () => {
    expect(peekActionSlots('retry-discard')).toEqual({ primary: 'retry', showDiscard: true });
    expect(peekActionSlots('consent-discard')).toEqual({ primary: 'consent', showDiscard: true });
    expect(peekActionSlots('discard-only')).toEqual({ primary: null, showDiscard: true });
    expect(peekActionSlots('dismiss')).toEqual({ primary: 'ok', showDiscard: false });
    expect(peekActionSlots('none')).toEqual({ primary: null, showDiscard: false });
  });
});

describe('purged takes and the attention badge', () => {
  it('counts a cleanly purged take as dismissible, never as a failure', () => {
    // A thin take that purged cleanly is a normal outcome. Counting it in failedCount put a
    // "needs attention" badge on the activity button for something nothing is wrong with.
    const counts = pendingCounts([
      { jobId: '1', status: 'failed', error: TRANSCRIPT_TOO_SHORT_MESSAGE } as never,
    ]);
    expect(counts).toEqual({ activeCount: 0, failedCount: 0, dismissibleCount: 1 });
  });

  it('still counts a half-purged take as a failure, because its record needs removing', () => {
    const counts = pendingCounts([
      { jobId: '1', status: 'failed', error: TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE } as never,
    ]);
    expect(counts).toEqual({ activeCount: 0, failedCount: 1, dismissibleCount: 0 });
  });

  it('keeps a dismissible take in the activity total without badging it', () => {
    expect(
      activityCounts({ inFlight: [], failedCount: 0 }, [
        { jobId: '1', status: 'failed', error: TRANSCRIPT_TOO_SHORT_MESSAGE } as never,
      ]),
    ).toEqual({ inFlightCount: 0, failedCount: 0, activityCount: 1 });
  });
});

describe('a take whose entry was deleted (GOO-1040)', () => {
  const { DELETE_ENTRY_COPY } = jest.requireActual('../../journal/deleteEntryCopy');

  it('only acknowledges one that left nothing on the phone, and counts it as dismissible', () => {
    const cleared = take({ status: 'failed', error: DELETE_ENTRY_COPY.takeEntryDeleted });
    expect(pendingPeekContent(cleared, 0)).toMatchObject({
      label: DELETE_ENTRY_COPY.takeEntryDeletedLabel,
      detail: DELETE_ENTRY_COPY.takeEntryDeleted,
      controls: 'dismiss',
    });
    expect(pendingCounts([cleared])).toEqual({ activeCount: 0, failedCount: 0, dismissibleCount: 1 });
  });

  it('offers Discard alone, never Retry, for one whose removal did not finish', () => {
    const stuck = take({ status: 'failed', error: DELETE_ENTRY_COPY.takeEntryDeletedKept });
    expect(pendingPeekContent(stuck, 0)).toMatchObject({
      label: DELETE_ENTRY_COPY.takeEntryDeletedLabel,
      controls: 'discard-only',
    });
    expect(pendingCounts([stuck])).toEqual({ activeCount: 0, failedCount: 1, dismissibleCount: 0 });
  });
});

// GRK-17: a take the server held as entry_deleting showed the raw `entry_deleting [code=P0001]`.
describe('a take whose entry is being deleted (GOO-1040)', () => {
  const { DELETE_ENTRY_STAMP_COPY } = jest.requireActual('../../journal/deleteEntryCopy');

  it('says what finishes it instead of the raw refusal, and keeps Retry and Discard', () => {
    const held = take({ status: 'failed', error: 'entry_deleting [code=P0001]' });
    expect(pendingPeekContent(held, 0)).toMatchObject({
      label: "Couldn't finish this entry",
      detail: DELETE_ENTRY_STAMP_COPY.takeHeld,
      controls: 'retry-discard',
    });
  });

  it('leaves any other failure line as it was', () => {
    expect(pendingPeekContent(take({ status: 'failed', error: 'Network down' }), 0).detail).toBe('Network down');
  });
});
