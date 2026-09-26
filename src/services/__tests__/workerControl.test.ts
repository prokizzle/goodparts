import { queueRuntime } from '../transcriptionQueueRuntime';
import {
  abortWorkerJob,
  holdWorkerJob,
  releaseWorkerJob,
  workerJobSignal,
} from '../transcriptionDrain/workerControl';

// workerControl wakes the drain loop from a timer; nothing here schedules one, and the loop's own
// import graph reaches the native and network edges.
jest.mock('../transcriptionDrain/drainLoop', () => ({ drainTranscriptions: jest.fn() }));

afterEach(() => {
  releaseWorkerJob();
});

// GOO-764. The provider's saves run inside the worker's hold but are called with the job id only,
// so they read the take's discard signal here to end a purchase-sync wait on a Discard.
describe('workerJobSignal', () => {
  it('is the signal the worker holds for this take, and aborts with the discard', () => {
    const held = holdWorkerJob('7');
    expect(workerJobSignal('7')).toBe(held);
    expect(held.aborted).toBe(false);

    abortWorkerJob('7');
    expect(workerJobSignal('7')?.aborted).toBe(true);
  });

  it('is undefined for a take the worker does not hold, so another take cannot end its wait', () => {
    holdWorkerJob('7');
    expect(workerJobSignal('8')).toBeUndefined();
    abortWorkerJob('8');
    expect(workerJobSignal('7')?.aborted).toBe(false);
  });

  it('is undefined once the worker lets go, and a later hold of the same take gets a fresh one', () => {
    const first = holdWorkerJob('7');
    releaseWorkerJob();
    expect(queueRuntime.workerJob).toBeNull();
    expect(workerJobSignal('7')).toBeUndefined();

    abortWorkerJob('7');
    expect(first.aborted).toBe(false);
    const second = holdWorkerJob('7');
    expect(workerJobSignal('7')).toBe(second);
    expect(second).not.toBe(first);
  });
});
