import * as Sentry from '@sentry/react-native';
import {
  beginKillSwitchRead,
  hydrateKillSwitches,
  isFeatureOn,
  recordCloudVoicePaused,
  subscribeKillSwitches,
} from '../killSwitches';
import { queueRuntime } from '../transcriptionQueueRuntime';
import { defer as deferJob, type TranscriptionJob } from '../transcriptionQueue';
import type { Transcriber } from '../transcription/types';
import { runsOnTestLab } from '../testLab';
import { notifyPaused } from './notifications';
import { drainTranscriptions } from './drainLoop';
import type { DrainIteration } from './types';

/**
 * The cloud_voice kill switch in the drain (GOO-1019, Nick 2026-10-10: pause and hold). While it
 * is off, a cloud take is held exactly as cloudOfflineGate holds one: deferred at the head of the
 * queue with its WAV kept, never failed, and its card marked 'paused'. It never falls back to the
 * on-device engine. The drain runs again when the switch comes back on.
 */

// The one wake waiting for the switch, so a run of held takes arms it once.
let resumeWake: (() => void) | null = null;

/** Drain again the moment cloud_voice goes from off to on. One wake, however many takes wait. */
export function registerCloudVoiceResumeDrain(): void {
  if (resumeWake) return;
  resumeWake = subscribeKillSwitches((next, previous) => {
    if (previous.cloud_voice || !next.cloud_voice) return;
    resumeWake?.();
    resumeWake = null;
    void drainTranscriptions();
  });
}

/** Hold a cloud take while cloud transcription is switched off. */
export function holdForCloudVoicePause(job: TranscriptionJob): DrainIteration {
  Sentry.addBreadcrumb({
    category: 'transcription',
    level: 'info',
    message: 'take held: cloud voice is paused',
    data: { jobId: job.jobId },
  });
  notifyPaused(job.jobId, job.uid);
  queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
  registerCloudVoiceResumeDrain();
  return 'break';
}

/**
 * goodparts-p71g: a Firebase Test Lab device (Play's pre-launch report) never sends a take to
 * cloud transcription. The take is held as a paused one is, so it stays on the device with its
 * WAV, but no switch will release it: Test Lab stays Test Lab for the whole run.
 */
function holdOnTestLab(job: TranscriptionJob): DrainIteration {
  Sentry.addBreadcrumb({
    category: 'transcription',
    level: 'info',
    message: 'take held: Test Lab device',
    data: { jobId: job.jobId },
  });
  notifyPaused(job.jobId, job.uid);
  queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
  return 'break';
}

/**
 * Before cloudOfflineGate: a cloud take does not go out while the switch is off. Waits for the
 * stored switches first, so a cold launch's drain asks what the device last read rather than the
 * fail-safe default, which holds cloud voice off until anything is read.
 */
export async function cloudVoicePausedGate(
  job: TranscriptionJob,
  transcriber: Transcriber,
): Promise<DrainIteration | 'proceed'> {
  if (transcriber.id !== 'cloudAssemblyAI') return 'proceed';
  if (runsOnTestLab()) return holdOnTestLab(job);
  await hydrateKillSwitches();
  if (isFeatureOn('cloud_voice')) return 'proceed';
  return holdForCloudVoicePause(job);
}

/**
 * How long to wait before each read of the switch that a cloud_voice_paused answer arms. Three
 * reads, then none: the foreground, reconnect and launch reads still recover the take after that.
 */
export const SERVER_PAUSE_RECHECK_DELAYS_MS: readonly number[] = [30_000, 120_000, 600_000];

// The recheck waiting to run, so a run of paused takes arms one, and how many this pause episode
// has used. An episode ends when the server confirms the pause, or when the transcribe function
// accepts a take: either way the next pause starts with the full budget. Within an episode the
// budget holds, so rechecks that read on while the function keeps pausing cannot spin.
let recheckTimer: ReturnType<typeof setTimeout> | null = null;
let rechecksUsed = 0;

/**
 * Asks the server for the switches, as whoever is signed in when it fires: the switches are the
 * app's, not the take's account's. On, the resume wake drains the take. Off, the pause is real:
 * stop, and give the next pause a fresh budget. A failed read waits longer and asks again. With
 * no session there is nothing to ask; the read at sign-in answers instead. Required lazily: the
 * drain's gates must never load supabase-js for this.
 */
async function recheckCloudVoice(): Promise<void> {
  const uid = queueRuntime.transcriptionCallbacks?.currentUid() ?? null;
  if (uid === null) return;
  const { fetchKillSwitches } = require('../../supabase/killSwitches') as typeof import('../../supabase/killSwitches');
  const apply = beginKillSwitchRead();
  const read = await fetchKillSwitches(uid);
  apply(read);
  if (read.kind === 'read' && read.rows.cloud_voice === false) {
    rechecksUsed = 0;
    return;
  }
  if (read.kind === 'failed') armCloudVoiceRecheck();
}

function armCloudVoiceRecheck(): void {
  if (recheckTimer !== null || rechecksUsed >= SERVER_PAUSE_RECHECK_DELAYS_MS.length) return;
  const delay = SERVER_PAUSE_RECHECK_DELAYS_MS[rechecksUsed];
  rechecksUsed += 1;
  recheckTimer = setTimeout(() => {
    recheckTimer = null;
    void recheckCloudVoice();
  }, delay);
}

/**
 * The `transcribe` function accepted a cloud take: whatever paused it before is over, so the next
 * pause gets the full recheck budget. A recheck still waiting is dropped; nothing is held for it.
 */
export function noteCloudVoiceAccepted(): void {
  rechecksUsed = 0;
  if (recheckTimer === null) return;
  clearTimeout(recheckTimer);
  recheckTimer = null;
}

/**
 * The `transcribe` function answered cloud_voice_paused (CloudVoicePausedError). Recorded as if
 * read, then held like the gate. The function gives the same answer when its own read of the
 * switch fails, so the answer may be a transient database failure, not the switch: a bounded
 * recheck reads the switch again. Without it a foregrounded, online app, which gets no foreground
 * or reconnect read, would hold every take until the next launch.
 */
export function holdForServerCloudVoicePause(job: TranscriptionJob): DrainIteration {
  recordCloudVoicePaused();
  armCloudVoiceRecheck();
  return holdForCloudVoicePause(job);
}
