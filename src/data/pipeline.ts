export type JobType =
  | 'entry'
  | 'digest'
  | 'insights'
  | 'refinement'
  | 'longitudinal'
  | 'reanalysis';

export type JobState = 'running' | 'queued' | 'paused' | 'done' | 'failed';

export type StageStatus = 'done' | 'active' | 'upcoming' | 'failed' | 'paused' | 'queued';

export interface PipelineStage {
  readonly key: string;
  readonly gentle: string;
  readonly tech: string;
  readonly fn: string;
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

export const ENTRY_STAGES: readonly PipelineStage[] = [
  // Sub-steps describe the SERVER-side async leg only: the entry row (and so
  // this stage) exists only after the client upload + submit_audio_entry have
  // already succeeded, so naming the client upload here would show a finished
  // step as in-flight.
  { key: 'transcribing',      gentle: 'Transcribing',          tech: 'AssemblyAI · async',                            fn: 'transcribeAudio',   icon: 'feather',  tone: '#8a9385', sub: ['Queued for transcription', 'Transcribing in the cloud'] },
  // Same constraint as 'transcribing' above, on BOTH submit paths: no client
  // upload is ever in flight here. `submit_entry` stores a transcript with no
  // audio at all, and an audio-first entry only reaches 'received' once the
  // provider's transcript has been written to the row. What is actually true at
  // this point is "transcript stored, pipeline queued" (both RPCs end in a
  // pgmq.send), so the copy says that rather than describing a Cloud Storage
  // upload that already finished — or never happened.
  { key: 'received',          gentle: 'Received',              tech: 'Transcript stored · queued for the pipeline',   fn: 'onEntryCreated',    icon: 'cloud',    tone: '#8a9385', sub: ['Saving your entry', 'Queuing the pipeline'] },
  { key: 'cleaning',          gentle: 'Tidying the words',     tech: 'cleanupTranscript · gemini-2.0-flash',          fn: 'cleanupTranscript', icon: 'feather',  tone: '#7a8b6e', sub: ['Removing filler and false starts', 'Restoring punctuation'] },
  { key: 'analyzing',         gentle: 'Listening for parts',   tech: 'decisionEngine → detectParts → upsertParts',    fn: 'analyzeEntry',      icon: 'people',   tone: '#5c6b5a', sub: ['Pre-screening against your parts library', 'Asking the model', 'Reconciling with known parts'] },
  { key: 'detecting_persons', gentle: 'Noticing who came up',  tech: 'detectPersons · summarizePersons',              fn: 'detectPersons',     icon: 'tag',      tone: '#a07259', sub: ['Scanning for people, places & situations', 'Summarizing each mention'] },
  { key: 'mapping',           gentle: 'Mapping relationships', tech: 'mapRelationships',                              fn: 'mapRelationships',  icon: 'link',     tone: '#c4956a', sub: ['Linking parts to one another', 'Weighting by intensity'] },
  { key: 'forecasting',       gentle: 'Sensing the shape',     tech: 'generateForecast · background',                 fn: 'generateForecast',  icon: 'compass',  tone: '#7a8b6e', sub: ['Comparing against recent entries'] },
  { key: 'synthesizing',      gentle: 'Weaving connections',   tech: 'synthesizeMemory · embedEntry · findConnections', fn: 'synthesizeMemory', icon: 'sparkles', tone: '#5c6b5a', sub: ['Embedding the entry', 'Searching for echoes', 'Synthesizing memory'] },
];

const INSIGHT_STAGES: readonly PipelineStage[] = [
  { key: 'gathering', gentle: 'Gathering the week', tech: 'generateInsights · loadRecentEntries', fn: 'generateInsights', icon: 'book',     tone: '#7a8b6e', sub: ['Reading the last 7 days', 'Loading active parts'] },
  { key: 'patterns',  gentle: 'Finding patterns',   tech: 'detectPatterns · gemini-2.0-flash',    fn: 'generateInsights', icon: 'sparkles', tone: '#5c6b5a', sub: ['Clustering by part & mention', 'Ranking by recurrence'] },
  { key: 'writing',   gentle: 'Writing the brief',  tech: 'composeInsight · claude-3.5-sonnet',   fn: 'generateInsights', icon: 'lightbulb', tone: '#c4956a', sub: ['Drafting in your voice', 'Choosing a prompt to sit with'] },
];

const REFINE_STAGES: readonly PipelineStage[] = [
  { key: 'embedding', gentle: 'Re-reading your parts', tech: 'backfillEmbeddings · text-embedding-3', fn: 'findDuplicateParts', icon: 'layers', tone: '#7a8b6e', sub: ['Embedding every part'] },
  { key: 'comparing', gentle: 'Looking for overlap',   tech: 'findDuplicateParts · cosine ≥ 0.86',    fn: 'findDuplicateParts', icon: 'merge',  tone: '#5c6b5a', sub: ['Comparing pairs', 'Scoring similarity'] },
  { key: 'proposing', gentle: 'Preparing a suggestion', tech: 'createRefinementProposal',             fn: 'refineEntryParts',   icon: 'people', tone: '#a07259', sub: ['Drafting a gentle proposal'] },
];

const DIGEST_STAGES: readonly PipelineStage[] = [
  { key: 'collecting', gentle: 'Collecting your week', tech: 'weeklyDigest · onSchedule(mon 8am)', fn: 'weeklyDigest', icon: 'calendar', tone: '#7a8b6e', sub: ['Pulling entries & parts'] },
  { key: 'composing',  gentle: 'Composing the digest', tech: 'composeDigest · gemini-2.0-flash',   fn: 'weeklyDigest', icon: 'feather',  tone: '#c4956a', sub: ['Summarizing themes', 'Selecting moments'] },
  { key: 'scheduling', gentle: 'Scheduling delivery',  tech: 'enqueueNotification · Cloud Tasks',  fn: 'weeklyDigest', icon: 'bell',     tone: '#a07259', sub: ['Queuing a notification'] },
];

const LONGITUDINAL_STAGES: readonly PipelineStage[] = [
  { key: 'loading',    gentle: 'Loading your history',  tech: 'longitudinalAnalysis · onSchedule', fn: 'longitudinalAnalysis', icon: 'book',     tone: '#7a8b6e', sub: ['Reading 90 days of entries'] },
  { key: 'arcs',       gentle: 'Looking for long arcs', tech: 'analyzeArc · deepseek-v3',           fn: 'longitudinalAnalysis', icon: 'compass',  tone: '#5c6b5a', sub: ['Tracing each part over time', 'Detecting slow shifts'] },
  { key: 'reflecting', gentle: 'Drafting a reflection', tech: 'composeNarrative',                   fn: 'longitudinalAnalysis', icon: 'sparkles', tone: '#a07259', sub: ['Writing what changed'] },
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
