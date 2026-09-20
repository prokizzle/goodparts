import { queueRuntime } from '../transcriptionQueueRuntime';
import { startNext } from '../transcriptionQueue';
import { holdWorkerJob, releaseWorkerJob } from './workerControl';
import { processDrainJob } from './processJob';

/**
 * Single-flight background worker. Drains the FIFO, transcribing one job at a
 * time on whisper's one context. On success: save the entry, drop the job +
 * WAV. On failure (transcribe error / timeout / no-speech / save): retain the
 * WAV + persisted meta for Retry / relaunch. Re-entrant callers (enqueue, Retry,
 * startup) no-op while a drain is running; the loop picks up jobs added
 * mid-flight because it re-reads `queueRuntime.queueState` each iteration.
 */
export async function drainTranscriptions(): Promise<void> {
  if (queueRuntime.transcribeInFlight) return;
  queueRuntime.transcribeInFlight = true;
  try {
    for (;;) {
      // Every way out of an iteration comes back here or reaches the finally below, so these two
      // releases cover each `continue` and `break` without one per exit.
      releaseWorkerJob();
      const next = startNext(queueRuntime.queueState);
      queueRuntime.queueState = next.state;
      const job = next.job;
      if (!job) break;
      const discardSignal = holdWorkerJob(job.jobId);
      const iteration = await processDrainJob(job, discardSignal);
      if (iteration === 'break') break;
    }
  } finally {
    releaseWorkerJob();
    queueRuntime.transcribeInFlight = false;
  }
}
