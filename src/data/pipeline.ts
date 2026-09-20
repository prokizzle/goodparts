import { ENTRY_STAGE_KEYS } from './entry-stage-keys';

export type JobType =
  | 'entry'
  | 'digest'
  | 'insights'
  | 'refinement'
  | 'longitudinal'
  | 'reanalysis';

export type JobState = 'running' | 'queued' | 'paused' | 'done' | 'failed';

export type StageStatus = 'done' | 'active' | 'upcoming' | 'failed' | 'paused' | 'queued';

/**
 * A stage as the user sees it. Deliberately carries no technical description of
 * the backend leg behind it: `tech` and `fn` fields used to sit here naming
 * AssemblyAI, gemini-2.0-flash, claude-3.5-sonnet and Firebase Cloud Function
 * entrypoints, and had drifted two providers and one entire backend out of date
 * before anyone noticed (GOO-431). Nothing rendered them, so nothing could
 * enforce them. If a technical view is ever wanted, derive it from the worker
 * rather than restating it here by hand.
 */
export interface PipelineStage {
  readonly key: string;
  readonly gentle: string;
  readonly icon: string;
  readonly tone: string;
  readonly sub: readonly string[];
}

export interface PipelineJob {
  id: string;
  type: JobType;
  title: string;
  sub?: string;
  entryHint?: string;
  state: JobState;
  stageIndex: number;
  stageKey: string;
  stageProgress: number;
  subIndex: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  failedStage?: string;
  settle?: string[];
  mood?: string;
}

export const JOB_TYPES: Record<JobType, { label: string; icon: string; tone: string }> = {
  entry:        { label: 'New entry',        icon: 'mic-fill',  tone: '#a67a4f' },
  reanalysis:   { label: 'Re-analysis',      icon: 'refresh',   tone: '#5c6b5a' },
  insights:     { label: 'Insights',         icon: 'lightbulb', tone: '#c4956a' },
  refinement:   { label: 'Parts refinement', icon: 'merge',     tone: '#a07259' },
  digest:       { label: 'Weekly digest',    icon: 'calendar',  tone: '#7a8b6e' },
  longitudinal: { label: 'Longitudinal',     icon: 'compass',   tone: '#7a8b6e' },
};

export const JOB_STATES: Record<JobState, { label: string; icon: string; tone: string }> = {
  running: { label: 'Working',   icon: 'spinner',   tone: '#5c6b5a' },
  queued:  { label: 'Waiting',   icon: 'hourglass', tone: '#8a9385' },
  paused:  { label: 'Paused',    icon: 'wifi-off',  tone: '#a07259' },
  done:    { label: 'Complete',  icon: 'check',     tone: '#5c8a54' },
  failed:  { label: 'Needs you', icon: 'alert',     tone: '#c45b4a' },
};

const ENTRY_STAGE_COPY = {
  // Sub-steps describe the SERVER-side async leg only: the entry row (and so
  // this stage) exists only after the client upload + submit_audio_entry have
  // already succeeded, so naming the client upload here would show a finished
  // step as in-flight.
  transcribing: { gentle: 'Transcribing',           icon: 'feather',  tone: '#8a9385', sub: ['Queued for transcription', 'Transcribing in the cloud'] },
  // Same constraint as 'transcribing' above, on BOTH submit paths: no client
  // upload is ever in flight here. `submit_entry` stores a transcript with no
  // audio at all, and an audio-first entry only reaches 'received' once the
  // provider's transcript has been written to the row. What is actually true at
  // this point is "transcript stored, pipeline queued" (both RPCs end in a
  // pgmq.send), so the copy says that rather than describing a Cloud Storage
  // upload that already finished — or never happened.
  received: { gentle: 'Received',               icon: 'cloud',    tone: '#8a9385', sub: ['Saving your entry', 'Queuing the pipeline'] },
  cleaning: { gentle: 'Tidying the words',      icon: 'feather',  tone: '#7a8b6e', sub: ['Removing filler and false starts', 'Restoring punctuation'] },
  analyzing: { gentle: 'Listening for parts',    icon: 'people',   tone: '#5c6b5a', sub: ['Pre-screening against your parts library', 'Asking the model', 'Reconciling with known parts'] },
  detecting_persons: { gentle: 'Noticing who came up',   icon: 'tag',      tone: '#a07259', sub: ['Scanning for people, places & situations', 'Summarizing each mention'] },
  mapping: { gentle: 'Mapping relationships',  icon: 'link',     tone: '#c4956a', sub: ['Linking parts to one another', 'Weighting by intensity'] },
  forecasting: { gentle: 'Sensing the shape',      icon: 'compass',  tone: '#7a8b6e', sub: ['Comparing against recent entries'] },
  synthesizing: { gentle: 'Weaving connections',    icon: 'sparkles', tone: '#5c6b5a', sub: ['Embedding the entry', 'Searching for echoes', 'Synthesizing memory'] },
} satisfies Record<(typeof ENTRY_STAGE_KEYS)[number] | 'transcribing' | 'received' | 'forecasting' | 'synthesizing', Omit<PipelineStage, 'key'>>;

/**
 * The drawn journey for a backend shape.
 *
 * A parameter rather than a read of process.env inside the expression: an env-dependent
 * branch at module scope is dead code in whichever build is running, so one side of it can
 * never be covered and the 100% branch threshold fails under one of the two shapes. Same
 * lesson as entryStatusStageIndex below — take the input, do not close over it.
 *
 * The Firebase fallback still runs forecast and synthesis before completion; the Supabase
 * journey ends at mapping, with post-enrichment running after the entry is already
 * complete.
 */
export function entryStagesFor(useSupabase: boolean): readonly PipelineStage[] {
  const keys = [
    'transcribing',
    'received',
    ...ENTRY_STAGE_KEYS,
    ...(useSupabase ? [] : (['forecasting', 'synthesizing'] as const)),
  ] as const;
  return keys.map((key) => ({ key, ...ENTRY_STAGE_COPY[key] }));
}

export const ENTRY_STAGES: readonly PipelineStage[] =
  entryStagesFor(process.env.EXPO_PUBLIC_USE_SUPABASE === 'true');

/**
 * Every status this build knows a name for, whether or not it is on the journey above.
 *
 * The journey is what the app DRAWS; this is what it RECOGNIZES, and the two cannot be the
 * same list. App and worker deploy independently, so a build that has dropped
 * `forecasting`/`synthesizing` from the Supabase journey still meets entries that an
 * in-flight older worker parked in exactly those statuses. Recognizing only the drawn
 * stages turns a healthy entry into "Needs you" (review catch on #484) — the worst possible
 * misreport, because the entry is fine and the user is told to act.
 */
export const KNOWN_ENTRY_STATUSES: readonly string[] = Object.keys(ENTRY_STAGE_COPY);

/** Copy for a known status, drawn or not — same table, so the two can never disagree. */
export function entryStatusCopy(status: string): Omit<PipelineStage, 'key'> | undefined {
  return (ENTRY_STAGE_COPY as Record<string, Omit<PipelineStage, 'key'>>)[status];
}

const INSIGHT_STAGES: readonly PipelineStage[] = [
  { key: 'gathering', gentle: 'Gathering the week', icon: 'book',      tone: '#7a8b6e', sub: ['Reading the last 7 days', 'Loading active parts'] },
  { key: 'patterns',  gentle: 'Finding patterns',   icon: 'sparkles',  tone: '#5c6b5a', sub: ['Clustering by part & mention', 'Ranking by recurrence'] },
  { key: 'writing',   gentle: 'Writing the brief',  icon: 'lightbulb', tone: '#c4956a', sub: ['Drafting in your voice', 'Choosing a prompt to sit with'] },
];

const REFINE_STAGES: readonly PipelineStage[] = [
  { key: 'embedding', gentle: 'Re-reading your parts',  icon: 'layers', tone: '#7a8b6e', sub: ['Embedding every part'] },
  { key: 'comparing', gentle: 'Looking for overlap',    icon: 'merge',  tone: '#5c6b5a', sub: ['Comparing pairs', 'Scoring similarity'] },
  { key: 'proposing', gentle: 'Preparing a suggestion', icon: 'people', tone: '#a07259', sub: ['Drafting a gentle proposal'] },
];

const DIGEST_STAGES: readonly PipelineStage[] = [
  { key: 'collecting', gentle: 'Collecting your week', icon: 'calendar', tone: '#7a8b6e', sub: ['Pulling entries & parts'] },
  { key: 'composing',  gentle: 'Composing the digest', icon: 'feather',  tone: '#c4956a', sub: ['Summarizing themes', 'Selecting moments'] },
  { key: 'scheduling', gentle: 'Scheduling delivery',  icon: 'bell',     tone: '#a07259', sub: ['Queuing a notification'] },
];

const LONGITUDINAL_STAGES: readonly PipelineStage[] = [
  { key: 'loading',    gentle: 'Loading your history',  icon: 'book',     tone: '#7a8b6e', sub: ['Reading 90 days of entries'] },
  { key: 'arcs',       gentle: 'Looking for long arcs', icon: 'compass',  tone: '#5c6b5a', sub: ['Tracing each part over time', 'Detecting slow shifts'] },
  { key: 'reflecting', gentle: 'Drafting a reflection', icon: 'sparkles', tone: '#a07259', sub: ['Writing what changed'] },
];

const STAGE_SETS: Record<JobType, readonly PipelineStage[]> = {
  entry: ENTRY_STAGES,
  reanalysis: ENTRY_STAGES,
  insights: INSIGHT_STAGES,
  refinement: REFINE_STAGES,
  digest: DIGEST_STAGES,
  longitudinal: LONGITUDINAL_STAGES,
};

export function stagesFor(job: Pick<PipelineJob, 'type'>): readonly PipelineStage[] {
  return STAGE_SETS[job.type] ?? ENTRY_STAGES;
}

export function jobProgress(job: PipelineJob): number {
  if (job.state === 'done') return 1;
  const stages = stagesFor(job);
  const clampedIndex = Math.min(Math.max(job.stageIndex, 0), stages.length - 1);
  const clampedFraction = Math.min(Math.max(job.stageProgress, 0), 1);
  return (clampedIndex + clampedFraction) / stages.length;
}

export function agoText(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function isSameLocalDay(a: number, b: number = Date.now()): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear()
    && da.getMonth() === db.getMonth()
    && da.getDate() === db.getDate();
}

export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

export function stageStatusFor(job: PipelineJob, stageIndex: number): StageStatus {
  if (job.state === 'done') return 'done';
  if (job.state === 'failed') {
    if (stageIndex < job.stageIndex) return 'done';
    if (stageIndex === job.stageIndex) return 'failed';
    return 'upcoming';
  }
  if (stageIndex < job.stageIndex) return 'done';
  if (stageIndex === job.stageIndex) {
    if (job.state === 'paused') return 'paused';
    if (job.state === 'queued') return 'queued';
    return 'active';
  }
  return 'upcoming';
}

/** Returns -1 when status is not a known stage key — callers must handle. */
export function pipelineStatusToStageIndex(stages: readonly PipelineStage[], status: string): number {
  return stages.findIndex((s) => s.key === status);
}

/**
 * Where to RENDER an entry status on the drawn journey.
 *
 * Recognizing an undrawn status as running is only half the compatibility story: the
 * renderer still needs an index, and the plain lookup returns -1, which `usePipelineJobs`
 * floors to 0 — so an entry an older worker had almost finished drew as "Transcribing" at
 * 100%, which reads as barely started rather than nearly done (review catch on #484).
 *
 * Every undrawn status is late-pipeline (forecast and synthesis run after mapping), so the
 * last drawn stage is the honest place for them: the bar is near full and the label names
 * the last thing this build knows the entry to have passed. A status that is not known at
 * all still returns -1 — that one is genuinely unrecognized and must not be drawn.
 *
 * `stages` is a parameter rather than a closed-over ENTRY_STAGES so the undrawn case is
 * reachable in a test whatever EXPO_PUBLIC_USE_SUPABASE happens to be. With ENTRY_STAGES
 * baked in, the Firebase shape draws forecasting/synthesizing and that branch is dead code
 * — which is how it passed locally and failed CI's 100% branch threshold at 99.96%.
 */
export function entryStatusStageIndex(
  status: string,
  stages: readonly PipelineStage[] = ENTRY_STAGES,
): number {
  const drawn = pipelineStatusToStageIndex(stages, status);
  if (drawn >= 0) return drawn;
  return KNOWN_ENTRY_STATUSES.includes(status) ? stages.length - 1 : -1;
}

export function subIndexFor(stage: PipelineStage, stageProgress: number): number {
  if (stage.sub.length === 0) return 0;
  const clamped = Math.min(Math.max(stageProgress, 0), 1);
  return Math.min(Math.floor(clamped * stage.sub.length), stage.sub.length - 1);
}

export interface BannerCopy {
  headline: string;
  sub: string;
}

export function bannerCopy(args: {
  runningCount: number;
  waitingCount: number;
  failedCount: number;
  runningStages: readonly PipelineStage[];
}): BannerCopy {
  const { runningCount, waitingCount, failedCount, runningStages } = args;
  let headline: string;
  if (failedCount > 0 && runningCount === 0) {
    headline = `${failedCount} ${failedCount === 1 ? 'job needs' : 'jobs need'} you`;
  } else if (runningCount > 0) {
    headline = `Tending ${runningCount} ${runningCount === 1 ? 'thing' : 'things'}`;
  } else {
    headline = `${waitingCount} waiting to start`;
  }

  let sub: string;
  if (runningCount > 0) {
    const stagesSub = runningStages.slice(0, 2).map((s) => s.gentle.toLowerCase()).join(' · ');
    sub = failedCount > 0
      ? `${stagesSub} · ${failedCount} ${failedCount === 1 ? 'needs' : 'need'} attention`
      : stagesSub;
  } else if (failedCount > 0) {
    sub = 'tap to resolve';
  } else if (waitingCount > 0) {
    sub = "will begin as soon as there's room";
  } else {
    sub = 'tap to resolve';
  }
  return { headline, sub };
}
