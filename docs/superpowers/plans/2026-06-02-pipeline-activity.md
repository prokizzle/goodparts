# Pipeline Activity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Pipeline Activity feature — TendingBanner on Journal home + full Activity screen (home/queue/detail) showing real-time Firestore pipeline status for entries and background jobs.

**Architecture:** New `usePipelineJobs()` hook derives job objects from journal store entries + live pipeline statuses. Shared `PipelineBanner` consumed by both Journal and Activity home. Activity is a stack screen pushed from Journal (no new tab). Animations use RN `Animated` API (no reanimated/moti deps).

**Tech Stack:** Expo SDK 56, Expo Router (File-based), Zustand, Firebase Firestore (onSnapshot), React Native Animated, TypeScript

---

### Task 1: Pipeline types and stage definitions

**Files:**
- Create: `goodparts-mobile/src/data/pipeline.ts`

- [ ] **Step 1: Write pipeline data module**

```typescript
// goodparts-mobile/src/data/pipeline.ts

export interface PipelineStage {
  key: string;
  gentle: string;
  tech: string;
  fn: string;
  icon: string;
  tone: string;
  sub: string[];
}

export interface PipelineJob {
  id: string;
  type: 'entry' | 'digest' | 'insights' | 'refinement' | 'longitudinal' | 'reanalysis';
  title: string;
  sub?: string;
  entryHint?: string;
  state: 'running' | 'queued' | 'paused' | 'done' | 'failed';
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

export const JOB_TYPES: Record<string, { label: string; icon: string; tone: string }> = {
  entry:        { label: 'New entry',      icon: 'mic-fill', tone: '#a67a4f' },
  reanalysis:   { label: 'Re-analysis',    icon: 'refresh',  tone: '#5c6b5a' },
  insights:     { label: 'Insights',       icon: 'lightbulb',tone: '#c4956a' },
  refinement:   { label: 'Parts refinement', icon: 'merge',  tone: '#a07259' },
  digest:       { label: 'Weekly digest',  icon: 'calendar', tone: '#7a8b6e' },
  longitudinal: { label: 'Longitudinal',   icon: 'compass',  tone: '#7a8b6e' },
};

export const JOB_STATES: Record<string, { label: string; icon: string; tone: string }> = {
  running: { label: 'Working',  icon: 'spinner',   tone: '#5c6b5a' },
  queued:  { label: 'Waiting',  icon: 'hourglass', tone: '#8a9385' },
  paused:  { label: 'Paused',   icon: 'wifi-off',  tone: '#a07259' },
  done:    { label: 'Complete', icon: 'check',     tone: '#5c8a54' },
  failed:  { label: 'Needs you',icon: 'alert',     tone: '#c45b4a' },
};

export const ENTRY_STAGES: PipelineStage[] = [
  { key: 'received',     gentle: 'Received',              tech: 'Audio saved to Cloud Storage',          fn: 'onEntryCreated',          icon: 'cloud',    tone: '#8a9385', sub: ['Uploading audio', 'Writing entry document'] },
  { key: 'transcribing', gentle: 'Transcribing',          tech: 'Speech → text · whisper-1',              fn: 'transcribeAudio',         icon: 'wave',     tone: '#7a8b6e', sub: ['Streaming audio to the model', 'Transcribing speech', 'Aligning timestamps'] },
  { key: 'cleaning',     gentle: 'Tidying the words',     tech: 'cleanupTranscript · gemini-2.0-flash',  fn: 'cleanupTranscript',       icon: 'feather',  tone: '#7a8b6e', sub: ['Removing filler and false starts', 'Restoring punctuation'] },
  { key: 'analyzing',    gentle: 'Listening for parts',   tech: 'decisionEngine → detectParts → upsertParts', fn: 'analyzeEntry',       icon: 'people',   tone: '#5c6b5a', sub: ['Pre-screening against your parts library', 'Asking the model', 'Reconciling with known parts'] },
  { key: 'detecting_persons', gentle: 'Noticing who came up', tech: 'detectPersons · summarizePersons',  fn: 'detectPersons',           icon: 'tag',      tone: '#a07259', sub: ['Scanning for people, places & situations', 'Summarizing each mention'] },
  { key: 'mapping',      gentle: 'Mapping relationships', tech: 'mapRelationships',                       fn: 'mapRelationships',        icon: 'link',     tone: '#c4956a', sub: ['Linking parts to one another', 'Weighting by intensity'] },
  { key: 'forecasting',  gentle: 'Sensing the shape',     tech: 'generateForecast · background',          fn: 'generateForecast',        icon: 'compass',  tone: '#7a8b6e', sub: ['Comparing against recent entries'] },
  { key: 'synthesizing', gentle: 'Weaving connections',   tech: 'synthesizeMemory · embedEntry · findConnections', fn: 'synthesizeMemory', icon: 'sparkles', tone: '#5c6b5a', sub: ['Embedding the entry', 'Searching for echoes', 'Synthesizing memory'] },
];

const INSIGHT_STAGES: PipelineStage[] = [
  { key: 'gathering',  gentle: 'Gathering the week',  tech: 'generateInsights · loadRecentEntries', fn: 'generateInsights', icon: 'book',     tone: '#7a8b6e', sub: ['Reading the last 7 days', 'Loading active parts'] },
  { key: 'patterns',   gentle: 'Finding patterns',    tech: 'detectPatterns · gemini-2.0-flash',    fn: 'generateInsights', icon: 'sparkles', tone: '#5c6b5a', sub: ['Clustering by part & mention', 'Ranking by recurrence'] },
  { key: 'writing',    gentle: 'Writing the brief',   tech: 'composeInsight · claude-3.5-sonnet',    fn: 'generateInsights', icon: 'lightbulb',tone: '#c4956a', sub: ['Drafting in your voice', 'Choosing a prompt to sit with'] },
];

const REFINE_STAGES: PipelineStage[] = [
  { key: 'embedding',  gentle: 'Re-reading your parts', tech: 'backfillEmbeddings · text-embedding-3', fn: 'findDuplicateParts', icon: 'layers',  tone: '#7a8b6e', sub: ['Embedding every part'] },
  { key: 'comparing',  gentle: 'Looking for overlap',   tech: 'findDuplicateParts · cosine ≥ 0.86',     fn: 'findDuplicateParts', icon: 'merge',   tone: '#5c6b5a', sub: ['Comparing pairs', 'Scoring similarity'] },
  { key: 'proposing',  gentle: 'Preparing a suggestion',tech: 'createRefinementProposal',               fn: 'refineEntryParts',   icon: 'people',  tone: '#a07259', sub: ['Drafting a gentle proposal'] },
];

const DIGEST_STAGES: PipelineStage[] = [
  { key: 'collecting', gentle: 'Collecting your week', tech: 'weeklyDigest · onSchedule(mon 8am)', fn: 'weeklyDigest', icon: 'calendar', tone: '#7a8b6e', sub: ['Pulling entries & parts'] },
  { key: 'composing',  gentle: 'Composing the digest', tech: 'composeDigest · gemini-2.0-flash',    fn: 'weeklyDigest', icon: 'feather',  tone: '#c4956a', sub: ['Summarizing themes', 'Selecting moments'] },
  { key: 'scheduling', gentle: 'Scheduling delivery',  tech: 'enqueueNotification · Cloud Tasks',    fn: 'weeklyDigest', icon: 'bell',     tone: '#a07259', sub: ['Queuing a notification'] },
];

const LONGITUDINAL_STAGES: PipelineStage[] = [
  { key: 'loading',   gentle: 'Loading your history', tech: 'longitudinalAnalysis · onSchedule', fn: 'longitudinalAnalysis', icon: 'book',     tone: '#7a8b6e', sub: ['Reading 90 days of entries'] },
  { key: 'arcs',      gentle: 'Looking for long arcs', tech: 'analyzeArc · deepseek-v3',           fn: 'longitudinalAnalysis', icon: 'compass',  tone: '#5c6b5a', sub: ['Tracing each part over time', 'Detecting slow shifts'] },
  { key: 'reflecting',gentle: 'Drafting a reflection', tech: 'composeNarrative',                   fn: 'longitudinalAnalysis', icon: 'sparkles', tone: '#a07259', sub: ['Writing what changed'] },
];

const STAGE_SETS: Record<string, PipelineStage[]> = {
  entry: ENTRY_STAGES,
  reanalysis: ENTRY_STAGES,
  insights: INSIGHT_STAGES,
  refinement: REFINE_STAGES,
  digest: DIGEST_STAGES,
  longitudinal: LONGITUDINAL_STAGES,
};

export function stagesFor(job: PipelineJob): PipelineStage[] {
  return STAGE_SETS[job.type] || ENTRY_STAGES;
}

export function jobProgress(job: PipelineJob): number {
  if (job.state === 'done') return 1;
  const stages = stagesFor(job);
  if (stages.length === 0) return 0;
  return (job.stageIndex + job.stageProgress) / stages.length;
}

export function agoText(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

export function stageStatusFor(job: PipelineJob, stageIndex: number): 'done' | 'active' | 'upcoming' | 'failed' {
  if (job.state === 'done') return 'done';
  if (job.state === 'failed') {
    return stageIndex < job.stageIndex ? 'done' : stageIndex === job.stageIndex ? 'failed' : 'upcoming';
  }
  return stageIndex < job.stageIndex ? 'done' : stageIndex === job.stageIndex ? 'active' : 'upcoming';
}

export function pipelineStatusToStageIndex(status: string): number {
  const i = ENTRY_STAGES.findIndex((s) => s.key === status);
  return i >= 0 ? i : 0;
}
```

- [ ] **Step 2: Verify compile**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1 | head -20
```

Expected: no type errors from the new file.

- [ ] **Step 3: Commit**

```bash
git add goodparts-mobile/src/data/pipeline.ts
git commit -m "feat: add pipeline types and stage definitions"
```

---

### Task 2: usePipelineJobs hook

**Files:**
- Create: `goodparts-mobile/src/hooks/usePipelineJobs.ts`

- [ ] **Step 1: Write the hook**

```typescript
// goodparts-mobile/src/hooks/usePipelineJobs.ts

import { useMemo, useRef, useEffect } from 'react';
import { useJournalStore } from '../store/journalStore';
import { PipelineJob, pipelineStatusToStageIndex, agoText } from '../data/pipeline';

const STATUS_TO_STATE: Record<string, PipelineJob['state']> = {
  received: 'running', transcribing: 'running', cleaning: 'running',
  analyzing: 'running', detecting_persons: 'running', mapping: 'running',
  forecasting: 'running', synthesizing: 'running',
  enriched: 'done', failed: 'failed',
};

export function usePipelineJobs(): PipelineJob[] {
  const entries = useJournalStore((s) => s.entries);
  const pipelineStatuses = useJournalStore((s) => s.pipelineStatuses);
  const watchPipeline = useJournalStore((s) => s.watchPipeline);
  const unsubs = useRef<Record<string, () => void>>({});

  useEffect(() => {
    const inFlight = entries.filter((e) => e.status !== 'enriched' && e.status !== 'failed');
    inFlight.forEach((e) => {
      if (!unsubs.current[e.id]) {
        unsubs.current[e.id] = watchPipeline(e.id);
      }
    });
    return () => {
      Object.values(unsubs.current).forEach((fn) => fn());
      unsubs.current = {};
    };
  }, [entries.length]);

  return useMemo(() => {
    return entries.map((entry): PipelineJob => {
      const ps = pipelineStatuses[entry.id];
      const status = entry.status || 'unknown';
      const state: PipelineJob['state'] = STATUS_TO_STATE[status] || 'queued';
      const stageIndex = pipelineStatusToStageIndex(ps?.status || status);

      return {
        id: entry.id,
        type: 'entry',
        title: (entry.transcript || '').length > 50
          ? (entry.transcript || '').substring(0, 47) + '...'
          : (entry.transcript || 'Journal entry'),
        sub: entry.createdAt ? `Voice · ${agoText(entry.createdAt.getTime())}` : undefined,
        entryHint: entry.createdAt
          ? entry.createdAt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
          : 'Just now',
        state,
        stageIndex,
        stageKey: ps?.status || status,
        stageProgress: ps?.fraction ?? 0,
        subIndex: 0,
        startedAt: entry.createdAt?.getTime(),
        finishedAt: state === 'done' ? entry.createdAt?.getTime() : undefined,
        error: state === 'failed' ? 'Processing did not complete. Tap to see details.' : undefined,
        failedStage: state === 'failed' ? ps?.displayName : undefined,
      };
    });
  }, [entries, pipelineStatuses]);
}
```

- [ ] **Step 2: Verify compile**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1 | head -20
```

- [ ] **Step 3: Commit**

```bash
git add goodparts-mobile/src/hooks/usePipelineJobs.ts
git commit -m "feat: add usePipelineJobs hook"
```

---

### Task 3: PipelineBanner shared component

**Files:**
- Create: `goodparts-mobile/src/components/PipelineBanner.tsx`
- Create: `goodparts-mobile/src/components/Constellation.tsx`

- [ ] **Step 1: Write the Constellation animation component**

```typescript
// goodparts-mobile/src/components/Constellation.tsx

import { useEffect, useRef } from 'react';
import { View, Animated, StyleSheet } from 'react-native';
import { PipelineStage, stagesFor } from '../data/pipeline';
import { PipelineJob } from '../data/pipeline';

interface Props {
  jobs: PipelineJob[];
  size?: number;
  reduceMotion?: boolean;
}

export function Constellation({ jobs, size = 56, reduceMotion = false }: Props) {
  const running = jobs.filter((j) => j.state === 'running');
  if (running.length === 0) return null;

  return (
    <View style={[styles.constellation, { width: size, height: size }]}>
      <BreatheSoft size={size} reduceMotion={reduceMotion} />
      {running.slice(0, 5).map((job, i) => {
        const stages = stagesFor(job);
        const stage = stages[job.stageIndex] || stages[0];
        return (
          <ConstellationDot
            key={job.id}
            index={i}
            total={running.length}
            colour={stage.tone}
            size={size}
            reduceMotion={reduceMotion}
          />
        );
      })}
    </View>
  );
}

function BreatheSoft({ size, reduceMotion }: { size: number; reduceMotion: boolean }) {
  const opacity = useRef(new Animated.Value(0.25)).current;
  useEffect(() => {
    if (reduceMotion) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.4, duration: 2000, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.25, duration: 2000, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [reduceMotion]);
  return (
    <Animated.View
      style={[
        styles.breatheSoft,
        { width: size, height: size, borderRadius: size / 2, opacity },
      ]}
    />
  );
}

function ConstellationDot({ index, total, colour, size, reduceMotion }: {
  index: number; total: number; colour: string; size: number; reduceMotion: boolean;
}) {
  const radius = total === 1 ? 0 : size * 0.28;
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  const x = size / 2 + Math.cos(angle) * radius - 5;
  const y = size / 2 + Math.sin(angle) * radius - 5;

  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.3, duration: 800 + index * 400, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 800 + index * 400, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [reduceMotion, index]);

  return (
    <Animated.View
      style={[
        styles.dot,
        {
          left: x, top: y,
          backgroundColor: colour,
          transform: [{ scale }],
          boxShadow: `0 0 0 3px ${colour}22`,
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  constellation: { position: 'relative', flexShrink: 0 },
  breatheSoft: {
    position: 'absolute',
    backgroundColor: 'rgba(196,149,106,0.25)',
  },
  dot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});
```

- [ ] **Step 2: Write PipelineBanner**

```typescript
// goodparts-mobile/src/components/PipelineBanner.tsx

import { View, Text, TouchableOpacity, StyleSheet, Animated, useEffect, useRef } from 'react-native';
import { useRouter } from 'expo-router';
import { PipelineJob, stagesFor, jobProgress } from '../data/pipeline';
import { Colors } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';
import { Constellation } from './Constellation';

interface Props {
  jobs: PipelineJob[];
}

export function PipelineBanner({ jobs }: Props) {
  const router = useRouter();
  const running = jobs.filter((j) => j.state === 'running');
  const waiting = jobs.filter((j) => j.state === 'queued' || j.state === 'paused');
  const failed = jobs.filter((j) => j.state === 'failed');

  const handleOpen = () => router.push('/activity');

  if (running.length === 0 && waiting.length === 0 && failed.length === 0) {
    return (
      <TouchableOpacity onPress={handleOpen} style={styles.idleRow} activeOpacity={0.7}>
        <View style={styles.idleCard}>
          <View style={styles.checkCircle}>
            <Text style={styles.checkIcon}>✓</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.idleTitle}>All settled</Text>
            <Text style={styles.idleSub}>Nothing is processing right now</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </View>
      </TouchableOpacity>
    );
  }

  const currentActions = running.map((j) => {
    const s = stagesFor(j);
    return s[j.stageIndex] || s[0];
  });

  const headline = failed.length > 0 && running.length === 0
    ? `${failed.length} ${failed.length === 1 ? 'job needs' : 'jobs need'} you`
    : running.length > 0
      ? `Tending ${running.length} ${running.length === 1 ? 'thing' : 'things'}`
      : `${waiting.length} waiting to start`;

  const sub = running.length > 0
    ? currentActions.slice(0, 2).map((s) => s.gentle.toLowerCase()).join(' · ')
    : waiting.length > 0 ? 'will begin as soon as there\'s room' : 'tap to resolve';

  return (
    <TouchableOpacity onPress={handleOpen} style={styles.bannerWrap} activeOpacity={0.9}>
      <View style={styles.banner}>
        <SweepShimmer runningCount={running.length} />
        <View style={styles.bannerRow}>
          <Constellation jobs={jobs} size={56} />
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>In the background</Text>
            <Text style={styles.headline}>{headline}</Text>
            <Text style={styles.sub} numberOfLines={1}>{sub}</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </View>
        {running.length > 0 && (
          <View style={styles.aggregateTrack}>
            {running.map((j) => (
              <View key={j.id} style={styles.trackSegment}>
                <View style={[styles.trackFill, {
                  width: `${jobProgress(j) * 100}%` as any,
                  backgroundColor: (stagesFor(j)[j.stageIndex] || stagesFor(j)[0]).tone,
                }]} />
              </View>
            ))}
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

function SweepShimmer({ runningCount }: { runningCount: number }) {
  const translateX = useRef(new Animated.Value(-1)).current;
  useEffect(() => {
    if (runningCount === 0) return;
    const anim = Animated.loop(
      Animated.timing(translateX, {
        toValue: 2,
        duration: 3000,
        useNativeDriver: true,
      })
    );
    anim.start();
    return () => anim.stop();
  }, [runningCount]);
  return (
    <Animated.View
      style={[
        styles.sweep,
        { transform: [{ translateX: translateX.interpolate({
          inputRange: [-1, 2],
          outputRange: [-400, 400],
        }) }] },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  idleRow: { paddingHorizontal: 18, paddingTop: 18 },
  idleCard: {
    flexDirection: 'row', alignItems: 'center', gap: 13,
    padding: 16, borderRadius: 16, backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5, borderColor: Colors.hairline,
    boxShadow: '0 1px 2px rgba(46,59,42,0.06)',
  },
  checkCircle: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(92,138,84,0.14)',
    alignItems: 'center', justifyContent: 'center',
  },
  checkIcon: { fontSize: 18, color: Colors.success, fontWeight: '700' },
  idleTitle: { fontFamily: Typography.title2.fontFamily, fontSize: 17, color: Colors.textPrimary, lineHeight: 22 },
  idleSub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  chevron: { fontSize: 18, color: Colors.textMuted, fontWeight: '300' },
  bannerWrap: { paddingHorizontal: 18, paddingTop: 18 },
  banner: {
    position: 'relative', overflow: 'hidden', borderRadius: 22,
    backgroundColor: Colors.surfaceCard,
    boxShadow: '0 2px 4px rgba(46,59,42,0.05), 0 12px 28px rgba(46,59,42,0.07)',
    padding: 18,
    borderWidth: 0.5, borderColor: 'rgba(196,149,106,0.15)',
  },
  sweep: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(196,149,106,0.06)',
  },
  bannerRow: { position: 'relative', flexDirection: 'row', alignItems: 'center', gap: 15 },
  eyebrow: { ...Typography.sectionEyebrow, color: Colors.textMuted, letterSpacing: 0.5, textTransform: 'none' },
  headline: { fontFamily: Typography.title2.fontFamily, fontSize: 21, color: Colors.textPrimary, lineHeight: 24, marginTop: 4 },
  sub: { fontSize: 12.5, color: Colors.textMuted, marginTop: 3 },
  aggregateTrack: { flexDirection: 'row', gap: 5, marginTop: 14 },
  trackSegment: {
    flex: 1, height: 4, borderRadius: 2,
    backgroundColor: 'rgba(46,59,42,0.08)', overflow: 'hidden',
  },
  trackFill: { position: 'absolute', top: 0, left: 0, bottom: 0, borderRadius: 2 },
});
```

- [ ] **Step 3: Verify compile**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1 | head -30
```

- [ ] **Step 4: Commit**

```bash
git add goodparts-mobile/src/components/Constellation.tsx goodparts-mobile/src/components/PipelineBanner.tsx
git commit -m "feat: add PipelineBanner and Constellation components"
```

---

### Task 4: ProcessingEntryCard component

**Files:**
- Create: `goodparts-mobile/src/components/ProcessingEntryCard.tsx`

- [ ] **Step 1: Write the component**

```typescript
// goodparts-mobile/src/components/ProcessingEntryCard.tsx

import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { PipelineJob, stagesFor, jobProgress } from '../data/pipeline';
import { Colors } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';
import { WorkingIndicator } from './WorkingIndicator';

interface Props {
  job: PipelineJob;
}

export function ProcessingEntryCard({ job }: Props) {
  const router = useRouter();
  const isFailed = job.state === 'failed';
  const stages = stagesFor(job);
  const stage = stages[job.stageIndex] || stages[0];
  const tone = isFailed ? Colors.error : stage.tone;

  return (
    <TouchableOpacity
      onPress={() => router.push({ pathname: '/activity/[id]', params: { id: job.id } })}
      style={[styles.card, isFailed && styles.cardFailed]}
      activeOpacity={0.7}
    >
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
          <Text style={styles.hint}>{job.entryHint || 'Just now'}</Text>
          {job.sub && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Text style={{ fontSize: 11, color: Colors.accent }}>~</Text>
              <Text style={[styles.voiceBadge, { color: Colors.accent }]}>
                {job.sub.replace('Voice · ', '')}
              </Text>
            </View>
          )}
        </View>
        <Text style={styles.chevron}>›</Text>
      </View>
      <Text style={[styles.statusText, isFailed && styles.statusTextFailed]}>
        {isFailed
          ? 'This one is waiting on you before it can be read.'
          : 'Still gathering what came up in this entry...'}
      </Text>
      <WorkingIndicator job={job} tone={tone} />
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${jobProgress(job) * 100}%` as any, backgroundColor: tone }]} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14, borderRadius: 14, backgroundColor: Colors.surfaceCard,
    borderWidth: 1, borderColor: Colors.hairline,
    boxShadow: '0 1px 2px rgba(46,59,42,0.04)',
  },
  cardFailed: { borderColor: 'rgba(196,91,74,0.2)' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  hint: { fontSize: 11.5, fontWeight: '600', color: Colors.textMuted, letterSpacing: 0.4 },
  voiceBadge: { fontSize: 11.5, fontWeight: '600' },
  chevron: { fontSize: 16, color: Colors.textMuted, fontWeight: '300' },
  statusText: { fontSize: 14, lineHeight: 20, color: Colors.textSecondary, fontStyle: 'italic', marginBottom: 10 },
  statusTextFailed: { color: Colors.textPrimary },
  progressTrack: {
    height: 4, borderRadius: 2, marginTop: 10,
    backgroundColor: 'rgba(46,59,42,0.07)', overflow: 'hidden',
  },
  progressFill: { height: 4, borderRadius: 2 },
});
```

- [ ] **Step 2: Write WorkingIndicator**

```typescript
// goodparts-mobile/src/components/WorkingIndicator.tsx

import { useEffect, useRef } from 'react';
import { View, Text, Animated, StyleSheet } from 'react-native';
import { PipelineJob, stagesFor, jobProgress } from '../data/pipeline';
import { Colors } from '../design-tokens/colors';

interface Props {
  job: PipelineJob;
  tone: string;
}

export function WorkingIndicator({ job, tone }: Props) {
  const stages = stagesFor(job);
  const stage = stages[job.stageIndex] || stages[0];
  const label = (() => {
    if (job.state === 'failed') return job.failedStage ? `Couldn't finish - ${job.failedStage}` : 'Needs you';
    if (job.state === 'paused') return 'Paused - waiting for Wi-Fi';
    if (job.state === 'queued') return 'Waiting in line';
    return stage.gentle + '...';
  })();

  const pulseScale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (job.state !== 'running') return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseScale, { toValue: 1.4, duration: 1000, useNativeDriver: true }),
        Animated.timing(pulseScale, { toValue: 1, duration: 1000, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [job.state]);

  return (
    <View style={styles.row}>
      {job.state === 'running' && (
        <Animated.View style={[styles.pulseRing, {
          borderColor: tone,
          transform: [{ scale: pulseScale }],
        }]} />
      )}
      <View style={[styles.dot, { backgroundColor: tone }]} />
      <Text style={[styles.label, { color: tone }]}>{label}</Text>
      {job.state === 'running' && (
        <Text style={styles.pct}>· {Math.round(jobProgress(job) * 100)}%</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pulseRing: {
    position: 'absolute', left: -4, top: -4,
    width: 16, height: 16, borderRadius: 8, borderWidth: 1.5,
  },
  label: { fontSize: 12.5, fontWeight: '600', letterSpacing: 0.5 },
  pct: { fontSize: 11.5, color: Colors.textMuted, fontWeight: '500' },
});
```

- [ ] **Step 3: Verify compile and commit**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1 | head -30
git add goodparts-mobile/src/components/ProcessingEntryCard.tsx goodparts-mobile/src/components/WorkingIndicator.tsx
git commit -m "feat: add ProcessingEntryCard and WorkingIndicator"
```

---

### Task 5: Activity screen — root stack layout

**Files:**
- Create: `goodparts-mobile/app/activity/_layout.tsx`
- Create: `goodparts-mobile/app/activity/index.tsx`

- [ ] **Step 1: Register activity route in root layout**

```typescript
// goodparts-mobile/app/_layout.tsx — replace the file with:

import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RevenueCatProvider } from '../src/revenuecat/provider';

export default function RootLayout() {
  return (
    <RevenueCatProvider>
      <SafeAreaProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="activity" options={{ animation: 'slide_from_right' }} />
        </Stack>
      </SafeAreaProvider>
    </RevenueCatProvider>
  );
}
```

- [ ] **Step 2: Write Activity stack layout**

```typescript
// goodparts-mobile/app/activity/_layout.tsx

import { Stack } from 'expo-router';

export default function ActivityLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="queue" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="[id]" options={{ animation: 'slide_from_right' }} />
    </Stack>
  );
}
```

- [ ] **Step 3: Write Activity home screen (placeholder)**

```typescript
// goodparts-mobile/app/activity/index.tsx

import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PipelineBanner } from '../../src/components/PipelineBanner';
import { ProcessingEntryCard } from '../../src/components/ProcessingEntryCard';

export default function ActivityHome() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const jobs = usePipelineJobs();
  const inFlight = jobs.filter((j) => j.state !== 'done');
  const activeCount = jobs.filter((j) => j.state === 'running').length;

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 50 }}
      style={{ backgroundColor: Colors.background }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.topBar}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>g</Text>
        </View>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          onPress={() => router.push('/activity/queue')}
          style={styles.activityPill}
          activeOpacity={0.7}
        >
          <View style={[styles.activityDot, { backgroundColor: activeCount > 0 ? Colors.accent : Colors.textMuted }]} />
          <Text style={styles.activityLabel}>Activity</Text>
          {activeCount > 0 && (
            <View style={styles.activityBadge}>
              <Text style={styles.activityBadgeText}>{activeCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      <View style={styles.greeting}>
        <Text style={Typography.sectionEyebrow}>Wednesday · May 14</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>Hello, friend.</Text>
      </View>

      <PipelineBanner jobs={jobs} />

      {inFlight.length > 0 && (
        <>
          <View style={styles.sectionHeader}>
            <Text style={Typography.sectionEyebrow}>What's tending now</Text>
          </View>
          <View style={styles.cardList}>
            {inFlight.map((job) => (
              <ProcessingEntryCard key={job.id} job={job} />
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 8 },
  logo: { width: 28, height: 28, borderRadius: 8, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  logoText: { fontFamily: Typography.title2.fontFamily, fontSize: 16, color: Colors.textOnPrimary },
  activityPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7, paddingHorizontal: 12,
    borderRadius: 999, backgroundColor: Colors.surfaceCard,
    boxShadow: '0 1px 2px rgba(46,59,42,0.06)',
  },
  activityDot: { width: 8, height: 8, borderRadius: 4 },
  activityLabel: { fontSize: 12.5, fontWeight: '600', color: Colors.textPrimary },
  activityBadge: {
    minWidth: 17, height: 17, borderRadius: 999, paddingHorizontal: 5,
    backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center',
  },
  activityBadgeText: { fontSize: 10, fontWeight: '700', color: Colors.white },
  greeting: { paddingHorizontal: 24, paddingBottom: 4 },
  sectionHeader: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 10 },
  cardList: { paddingHorizontal: 18, gap: 10 },
});
```

- [ ] **Step 4: Verify and commit**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1 | head -30
git add goodparts-mobile/app/activity/ goodparts-mobile/app/_layout.tsx
git commit -m "feat: add activity screen stack layout and home page"
```

---

### Task 6: Activity detail screen (Job Detail)

**Files:**
- Create: `goodparts-mobile/app/activity/[id].tsx`
- Create: `goodparts-mobile/src/components/StageGlyph.tsx`
- Create: `goodparts-mobile/src/components/JobStateChip.tsx`

- [ ] **Step 1: Write StageGlyph**

```typescript
// goodparts-mobile/src/components/StageGlyph.tsx

import { useEffect, useRef } from 'react';
import { View, Text, Animated, StyleSheet } from 'react-native';
import { PipelineStage } from '../data/pipeline';

const ICONS: Record<string, string> = {
  cloud: '☁', wave: '~', feather: '✧', people: '◉', tag: '◇',
  link: '∞', compass: '◎', sparkles: '✺', check: '✓', spinner: '◌',
  lightbulb: '★', layers: '▦', merge: '⨁', calendar: '▦',
};

interface Props {
  stage: PipelineStage;
  status: 'done' | 'active' | 'upcoming' | 'failed';
  size?: number;
  reduceMotion?: boolean;
}

export function StageGlyph({ stage, status, size = 38, reduceMotion = false }: Props) {
  const tone = stage.tone;
  const icon = ICONS[stage.icon] || '·';

  if (status === 'done') {
    return (
      <View style={[styles.node, { width: size, height: size, borderRadius: size / 2, backgroundColor: tone }]}>
        <Text style={[styles.nodeIcon, { fontSize: size * 0.44, color: '#fff' }]}>✓</Text>
      </View>
    );
  }

  if (status === 'active') {
    return <ActiveGlyph tone={tone} icon={icon} size={size} reduceMotion={reduceMotion} />;
  }

  return (
    <View style={[styles.node, {
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: 'rgba(46,59,42,0.04)', borderWidth: 1, borderColor: 'rgba(46,59,42,0.10)',
    }]}>
      <Text style={[styles.nodeIcon, { fontSize: size * 0.44, color: 'rgba(46,59,42,0.28)' }]}>{icon}</Text>
    </View>
  );
}

function ActiveGlyph({ tone, icon, size, reduceMotion }: {
  tone: string; icon: string; size: number; reduceMotion: boolean;
}) {
  const haloOpacity = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    if (reduceMotion) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(haloOpacity, { toValue: 0.55, duration: 1500, useNativeDriver: true }),
        Animated.timing(haloOpacity, { toValue: 0.3, duration: 1500, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [reduceMotion]);

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View style={[styles.halo, {
        width: size + 14, height: size + 14, borderRadius: (size + 14) / 2,
        top: -7, left: -7, backgroundColor: `${tone}33`, opacity: haloOpacity,
      }]} />
      <View style={[styles.node, {
        width: size, height: size, borderRadius: size / 2,
        backgroundColor: `${tone}22`, borderWidth: 1.5, borderColor: tone,
      }]}>
        <Text style={[styles.nodeIcon, { fontSize: size * 0.44, color: tone }]}>{icon}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  node: { alignItems: 'center', justifyContent: 'center' },
  nodeIcon: { fontWeight: '700' },
  halo: { position: 'absolute' },
});
```

- [ ] **Step 2: Write JobStateChip**

```typescript
// goodparts-mobile/src/components/JobStateChip.tsx

import { View, Text, StyleSheet } from 'react-native';
import { JOB_STATES } from '../data/pipeline';

interface Props {
  state: string;
  compact?: boolean;
}

export function JobStateChip({ state, compact = false }: Props) {
  const s = JOB_STATES[state] || JOB_STATES.queued;
  return (
    <View style={[styles.chip, compact && styles.chipCompact, { backgroundColor: `${s.tone}1a` }]}>
      <Text style={[styles.label, compact && styles.labelCompact, { color: s.tone }]}>
        {s.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  chipCompact: { paddingHorizontal: 7, paddingVertical: 2 },
  label: { fontSize: 11.5, fontWeight: '600', letterSpacing: 0.3 },
  labelCompact: { fontSize: 10.5 },
});
```

- [ ] **Step 3: Write Job Detail screen**

```typescript
// goodparts-mobile/app/activity/[id].tsx

import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PipelineJob, stagesFor, jobProgress, stageStatusFor, agoText, elapsedText, JOB_TYPES } from '../../src/data/pipeline';
import { StageGlyph } from '../../src/components/StageGlyph';
import { JobStateChip } from '../../src/components/JobStateChip';

export default function ActivityDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const jobs = usePipelineJobs();
  const job = jobs.find((j) => j.id === id);

  if (!job) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + 60 }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={{ color: Colors.primary, fontSize: 16 }}>← Back</Text>
        </TouchableOpacity>
        <Text style={[Typography.headline, { marginTop: 20 }]}>Job not found</Text>
      </View>
    );
  }

  const stages = stagesFor(job);
  const stage = stages[job.stageIndex] || stages[0];
  const tInfo = JOB_TYPES[job.type] || JOB_TYPES.entry;
  const isRunning = job.state === 'running';
  const isFailed = job.state === 'failed';
  const isDone = job.state === 'done';
  const tone = isFailed ? Colors.error : isDone ? Colors.success : isRunning ? stage.tone : '#8a9385';

  const headStatus = isFailed ? 'Couldn\'t finish'
    : isDone ? 'Tended'
    : job.state === 'paused' ? 'Paused'
    : job.state === 'queued' ? 'Waiting'
    : stage.gentle;

  const headSub = isFailed ? `Stopped at "${job.failedStage}"`
    : isDone ? (job.finishedAt ? `Finished ${agoText(job.finishedAt)}` : 'Complete')
    : job.state === 'queued' ? 'In line'
    : stage.sub[job.subIndex] || '';

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 50 }}
      style={{ backgroundColor: Colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Activity</Text>
        </TouchableOpacity>
        <JobStateChip state={job.state} />
      </View>

      <View style={styles.body}>
        <View style={styles.heroRow}>
          <JobTypeBadgeLocal type={job.type} size={48} />
          <View style={{ flex: 1 }}>
            <Text style={[Typography.sectionEyebrow, { textTransform: 'none', letterSpacing: 0.3 }]}>
              {tInfo.label}
            </Text>
            <Text style={styles.heroTitle}>{job.title}</Text>
          </View>
        </View>

        <View style={styles.statusCard}>
          <View style={styles.statusRow}>
            {isRunning
              ? <StageGlyph stage={stage} status="active" size={42} />
              : (
                <View style={[styles.statusIcon, { backgroundColor: `${tone}1c`, borderColor: `${tone}55`, borderWidth: 1 }]}>
                  <Text style={{ fontSize: 20, color: tone, fontWeight: '800' }}>
                    {isFailed ? '!' : isDone ? '✓' : '◌'}
                  </Text>
                </View>
              )}
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <Text style={styles.statusHeadline}>{headStatus}</Text>
                {isRunning && (
                  <Text style={styles.statusPct}>{Math.round(jobProgress(job) * 100)}%</Text>
                )}
              </View>
              <Text style={styles.statusSub}>{headSub}</Text>
            </View>
            {isRunning && job.startedAt && (
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.elapsedLabel}>elapsed</Text>
                <Text style={styles.elapsedValue}>{elapsedText(job.startedAt)}</Text>
              </View>
            )}
          </View>
          {(isRunning || job.state === 'queued' || job.state === 'paused') && (
            <View style={styles.overallTrack}>
              <View style={[styles.overallFill, { width: `${jobProgress(job) * 100}%` as any, backgroundColor: tone }]} />
            </View>
          )}
        </View>

        {isFailed && (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{job.error}</Text>
            <TouchableOpacity style={styles.retryBtn} activeOpacity={0.85}>
              <Text style={styles.retryText}>↻ Try again</Text>
            </TouchableOpacity>
          </View>
        )}

        {isDone && (
          <View style={styles.doneCard}>
            <Text style={styles.doneText}>
              Everything settled. Your entry is ready, with what came up gathered alongside it.
            </Text>
            <TouchableOpacity
              onPress={() => { router.back(); router.replace('/'); }}
              style={styles.viewEntryBtn}
              activeOpacity={0.85}
            >
              <Text style={styles.viewEntryText}>View the entry</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.spineSection}>
        <Text style={styles.spineLabel}>The journey of this entry</Text>
        <View style={styles.spine}>
          {stages.map((st, i) => {
            const status = stageStatusFor(job, i);
            const isLast = i === stages.length - 1;
            const connectorFill = i < job.stageIndex ? 1 : (i === job.stageIndex && isRunning ? job.stageProgress : 0);
            return (
              <View key={st.key}>
                <View style={styles.spineRow}>
                  <View style={styles.spineGlyphCol}>
                    {status === 'failed' ? (
                      <View style={[styles.failedCircle, { borderColor: Colors.error }]}>
                        <Text style={{ color: Colors.error, fontWeight: '800', fontSize: 16 }}>!</Text>
                      </View>
                    ) : (
                      <StageGlyph stage={st} status={status === 'active' && !isRunning ? 'upcoming' : status} size={38} />
                    )}
                  </View>
                  <View style={{ flex: 1, paddingBottom: isLast ? 6 : 16 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <Text style={[styles.stageName, status === 'upcoming' && styles.stageNameGhost]}>
                        {st.gentle}
                      </Text>
                      {status === 'active' && isRunning && (
                        <Text style={styles.spinner}>◌</Text>
                      )}
                    </View>
                    {status === 'active' && isRunning && (
                      <View style={styles.subSteps}>
                        {st.sub.map((sub, si) => {
                          const subDone = si < job.subIndex;
                          const subActive = si === job.subIndex;
                          return (
                            <View key={si} style={[styles.subStep, si > job.subIndex && { opacity: 0.4 }]}>
                              <Text style={[styles.subDot, { color: subActive ? st.tone : Colors.textMuted }]}>
                                {subDone ? '✓' : '·'}
                              </Text>
                              <Text style={[styles.subText, subActive && { fontWeight: '600', color: Colors.textPrimary }]}>
                                {sub}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    )}
                    {status === 'failed' && (
                      <Text style={styles.failedNote}>This step didn't complete. Everything before it is saved.</Text>
                    )}
                  </View>
                </View>
                {!isLast && (
                  <View style={[styles.connector, { marginLeft: 18, height: 38 }]}>
                    <View style={[styles.connectorFill, { height: `${connectorFill * 100}%` as any, backgroundColor: st.tone }]} />
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

function JobTypeBadgeLocal({ type, size = 40 }: { type: string; size?: number }) {
  const t = JOB_TYPES[type] || JOB_TYPES.entry;
  return (
    <View style={[styles.typeBadge, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: `${t.tone}18` }]}>
      <Text style={[styles.typeIcon, { fontSize: size * 0.44, color: t.tone }]}>
        {type === 'entry' ? '·' : type === 'digest' ? '▦' : type === 'insights' ? '★' : type === 'refinement' ? '⨁' : '◎'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 12,
    backgroundColor: 'rgba(244,241,236,0.86)',
  },
  backBtn: { paddingVertical: 4 },
  backText: { fontSize: 14, color: Colors.primary, fontWeight: '600' },
  body: { paddingHorizontal: 20, paddingTop: 6 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 14 },
  heroTitle: { fontFamily: Typography.title2.fontFamily, fontSize: 22, color: Colors.textPrimary, lineHeight: 26, marginTop: 3 },
  statusCard: {
    borderRadius: 16, padding: 16, backgroundColor: Colors.surfaceCard,
    boxShadow: '0 1px 2px rgba(46,59,42,0.06), 0 6px 16px rgba(46,59,42,0.05)',
    borderWidth: 0.5, borderColor: Colors.hairline,
    overflow: 'hidden',
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  statusHeadline: { fontFamily: Typography.title2.fontFamily, fontSize: 19, color: Colors.textPrimary, lineHeight: 22 },
  statusPct: { fontSize: 12.5, color: Colors.textMuted, fontWeight: '600' },
  statusSub: { fontSize: 12.5, color: Colors.textMuted, marginTop: 2 },
  elapsedLabel: { fontSize: 11, color: Colors.textMuted, fontWeight: '500' },
  elapsedValue: { fontSize: 13, color: Colors.textPrimary, fontWeight: '600' },
  overallTrack: {
    height: 5, borderRadius: 3, marginTop: 13,
    backgroundColor: 'rgba(46,59,42,0.07)', overflow: 'hidden',
  },
  overallFill: { height: 5, borderRadius: 3 },
  errorCard: {
    marginTop: 12, borderRadius: 16, padding: 16,
    backgroundColor: 'rgba(196,91,74,0.08)', borderWidth: 1, borderColor: 'rgba(196,91,74,0.22)',
  },
  errorText: { fontSize: 13.5, lineHeight: 20, color: '#9a3f31' },
  retryBtn: {
    marginTop: 13, height: 44, borderRadius: 12, backgroundColor: Colors.error,
    alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 3px 10px rgba(196,91,74,0.3)',
  },
  retryText: { color: '#fff', fontWeight: '600', fontSize: 14.5 },
  doneCard: {
    marginTop: 12, borderRadius: 16, padding: 16,
    backgroundColor: 'rgba(92,138,84,0.09)', borderWidth: 1, borderColor: 'rgba(92,138,84,0.20)',
  },
  doneText: { fontSize: 13.5, lineHeight: 20, color: Colors.textPrimary },
  viewEntryBtn: {
    marginTop: 13, height: 44, borderRadius: 12, backgroundColor: Colors.accent,
    alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 3px 10px rgba(196,149,106,0.3)',
  },
  viewEntryText: { color: '#fff', fontWeight: '600', fontSize: 14.5 },
  spineSection: { padding: 20, paddingTop: 22 },
  spineLabel: { ...Typography.sectionEyebrow, textTransform: 'none', letterSpacing: 0.3, marginBottom: 14 },
  spine: { position: 'relative' },
  spineRow: { flexDirection: 'row', gap: 14 },
  spineGlyphCol: { flexShrink: 0 },
  failedCircle: {
    width: 38, height: 38, borderRadius: 19, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
  },
  stageName: { fontWeight: '600', fontSize: 15.5, color: Colors.textPrimary },
  stageNameGhost: { color: 'rgba(46,59,42,0.40)' },
  spinner: { fontSize: 14, color: Colors.accent, fontWeight: '800' },
  subSteps: { marginTop: 7, gap: 4 },
  subStep: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  subDot: { width: 13, textAlign: 'center', fontWeight: '800', fontSize: 12 },
  subText: { fontSize: 12.5, color: Colors.textSecondary, lineHeight: 18 },
  failedNote: { marginTop: 6, fontSize: 12.5, color: '#a8493b', lineHeight: 18 },
  connector: { width: 2, backgroundColor: 'rgba(46,59,42,0.08)', borderRadius: 2, overflow: 'hidden' },
  connectorFill: { width: 2, borderRadius: 2 },
  typeBadge: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(196,149,106,0.26)' },
  typeIcon: { fontWeight: '800' },
});
```

- [ ] **Step 4: Verify and commit**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1 | head -30
git add goodparts-mobile/app/activity/[id].tsx goodparts-mobile/src/components/StageGlyph.tsx goodparts-mobile/src/components/JobStateChip.tsx
git commit -m "feat: add activity detail screen with pipeline spine"
```

---

### Task 7: Queue screen

**Files:**
- Create: `goodparts-mobile/app/activity/queue.tsx`

- [ ] **Step 1: Write Queue screen**

```typescript
// goodparts-mobile/app/activity/queue.tsx

import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PipelineJob, stagesFor, JOB_TYPES } from '../../src/data/pipeline';
import { JobStateChip } from '../../src/components/JobStateChip';

const GROUPS = [
  { key: 'running', label: 'Working now', filter: (j: PipelineJob) => j.state === 'running' },
  { key: 'waiting', label: 'Waiting', filter: (j: PipelineJob) => j.state === 'queued' || j.state === 'paused' },
  { key: 'done', label: 'Done today', filter: (j: PipelineJob) => j.state === 'done' },
];

export default function QueueScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const jobs = usePipelineJobs();

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 50 }}
      style={{ backgroundColor: Colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={{ paddingVertical: 4 }}>
          <Text style={{ fontSize: 14, color: Colors.primary, fontWeight: '600' }}>← Back</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.titleSection}>
        <Text style={Typography.sectionEyebrow}>Background activity</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 6 }]}>What's tending</Text>
      </View>

      {GROUPS.map((group) => {
        const rows = jobs.filter(group.filter);
        if (rows.length === 0) return null;
        return (
          <View key={group.key} style={{ marginBottom: 6 }}>
            <View style={styles.sectionHead}>
              <Text style={Typography.sectionEyebrow}>{group.label}</Text>
            </View>
            <View style={styles.list}>
              {rows.map((job) => (
                <TouchableOpacity
                  key={job.id}
                  onPress={() => router.push({ pathname: '/activity/[id]', params: { id: job.id } })}
                  style={styles.row}
                  activeOpacity={0.7}
                >
                  <View style={styles.rowContent}>
                    <View style={[styles.typeIndicator, { backgroundColor: (JOB_TYPES[job.type] || JOB_TYPES.entry).tone }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>{job.title}</Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {job.state === 'running'
                          ? (stagesFor(job)[job.stageIndex] || stagesFor(job)[0]).gentle + '...'
                          : job.state === 'queued' ? 'In line'
                          : job.state === 'paused' ? 'Waiting for Wi-Fi'
                          : 'Complete'}
                      </Text>
                    </View>
                    <JobStateChip state={job.state} compact />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 20, paddingVertical: 8 },
  titleSection: { paddingHorizontal: 24, paddingBottom: 14 },
  sectionHead: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 10 },
  list: { paddingHorizontal: 18, gap: 9 },
  row: {
    padding: 14, borderRadius: 14, backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5, borderColor: Colors.hairline,
    boxShadow: '0 1px 2px rgba(46,59,42,0.05)',
  },
  rowContent: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  typeIndicator: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  rowTitle: { fontSize: 14.5, fontWeight: '600', color: Colors.textPrimary },
  rowSub: { fontSize: 12.5, color: Colors.textMuted, marginTop: 2 },
});
```

- [ ] **Step 2: Verify and commit**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1 | head -30
git add goodparts-mobile/app/activity/queue.tsx
git commit -m "feat: add activity queue screen"
```

---

### Task 8: Integrate TendingBanner + Activity pill into Journal home

**Files:**
- Modify: `goodparts-mobile/app/(tabs)/journal.tsx`

- [ ] **Step 1: Update journal.tsx**

Add the TendingBanner, Activity pill, and in-flight cards to the journal screen. Replace the current file entirely with the updated version:

```typescript
// goodparts-mobile/app/(tabs)/journal.tsx

import { ScrollView, View, Text, TouchableOpacity, StyleSheet, Modal } from 'react-native';
import { useState, useEffect, useRef } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { ENTRIES, INSIGHTS, partById } from '../../src/data/model';
import { useJournalStore } from '../../src/store/journalStore';
import { startRecording, stopRecording } from '../../src/services/recording';
import { useRevenueCat } from '../../src/revenuecat/provider';
import { PaywallView } from '../../src/components/PaywallView';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PipelineBanner } from '../../src/components/PipelineBanner';
import { ProcessingEntryCard } from '../../src/components/ProcessingEntryCard';

export default function JournalTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const store = useJournalStore();
  const { isPro } = useRevenueCat();
  const [paywallVisible, setPaywallVisible] = useState(false);
  const hasLiveData = store.entries.length > 0;
  const jobs = usePipelineJobs();
  const inFlight = jobs.filter((j) => j.state !== 'done');
  const activeCount = jobs.filter((j) => j.state === 'running').length;

  // ... recording state (unchanged from original)
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const handleMic = async () => {
    if (recording) {
      setRecording(false);
      setTranscribing(true);
      const result = await stopRecording((s) => { setRecording(s.isRecording || false); setError(s.error || null); });
      if (result) { store.addEntry(result.transcription, result.duration); }
      else { setError('Transcription failed'); }
      setTranscribing(false);
    } else {
      setError(null);
      setDuration(0);
      await startRecording((s) => { setRecording(s.isRecording || false); setDuration(s.duration || 0); setError(s.error || null); });
    }
  };
  const formatDuration = (s: number) => { const m = Math.floor(s / 60); const sec = s % 60; return `${m}:${String(sec).padStart(2, '0')}`; };
  const entries = hasLiveData ? store.entries.map((e) => ({
    id: e.id, date: e.createdAt?.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) || 'Today',
    time: e.createdAt?.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) || '',
    snippet: (e.transcript || '').substring(0, 120) + ((e.transcript || '').length > 120 ? '...' : ''),
    transcript: e.transcript || '', parts: [] as string[], mood: 'tender' as const,
  })) : ENTRIES;
  const insight = hasLiveData && store.insights.length > 0
    ? { ...store.insights.sort((a, b) => b.priority - a.priority)[0], parts: [] }
    : INSIGHTS[0];

  return (
    <>
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }} showsVerticalScrollIndicator={false} style={{ backgroundColor: Colors.background }}>
      <View style={styles.homeHeader}>
        <View style={styles.logo}><Text style={styles.logoText}>g</Text></View>
        <View style={{ flex: 1 }} />
        {activeCount > 0 && (
          <TouchableOpacity
            onPress={() => router.push('/activity')}
            style={styles.activityPill}
            activeOpacity={0.7}
          >
            <View style={[styles.activityDot, { backgroundColor: Colors.accent }]} />
            <Text style={styles.activityPillLabel}>Activity</Text>
            <View style={styles.activityBadge}>
              <Text style={styles.activityBadgeText}>{activeCount}</Text>
            </View>
          </TouchableOpacity>
        )}
        {!isPro && (
          <TouchableOpacity onPress={() => setPaywallVisible(true)} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: Colors.accent + '22' }} activeOpacity={0.7}>
            <Text style={[Typography.captionBold, { color: Colors.accent, letterSpacing: 0.5 }]}>Pro</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.greeting}>
        <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>Wednesday · May 14</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>Hello, friend<Text style={{ color: Colors.accent }}>.</Text></Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
          <Text style={{ fontSize: 14 }}>🔥</Text>
          <Text style={[Typography.subheadline, { color: Colors.textSecondary }]}>12 days in a row · last entry yesterday</Text>
        </View>
      </View>

      <PipelineBanner jobs={jobs} />

      {inFlight.length > 0 && (
        <>
          <View style={styles.sectionHeader}>
            <Text style={Typography.sectionEyebrow}>Coming in</Text>
          </View>
          <View style={styles.inFlightList}>
            {inFlight.map((job) => (
              <ProcessingEntryCard key={job.id} job={job} />
            ))}
          </View>
        </>
      )}

      <View style={styles.recordingCard}>
        {recording ? (
          <View style={{ alignItems: 'center', paddingVertical: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.error }} />
              <Text style={[Typography.captionBold, { color: Colors.error, letterSpacing: 1.5 }]}>RECORDING</Text>
            </View>
            <Text style={[Typography.display, { fontSize: 36, color: Colors.textPrimary, fontVariant: ['tabular-nums'] }]}>{formatDuration(duration)}</Text>
            <Text style={[Typography.subheadline, { marginTop: 8, color: Colors.textSecondary }]}>Let any part speak. You can stop whenever.</Text>
            <View style={{ flexDirection: 'row', gap: 16, marginTop: 18, alignItems: 'center' }}>
              <TouchableOpacity style={styles.stopBtn} onPress={handleMic} activeOpacity={0.85}>
                <Text style={{ fontSize: 22, color: Colors.white }}>■</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : transcribing ? (
          <View style={{ alignItems: 'center', paddingVertical: 16 }}>
            <Text style={[Typography.subheadline, { color: Colors.textSecondary }]}>Transcribing your entry...</Text>
          </View>
        ) : (
          <>
            <View style={styles.recordingRow}>
              <TouchableOpacity style={styles.micBtn} onPress={handleMic} activeOpacity={0.85}>
                <Text style={{ fontSize: 24, color: Colors.white }}>🎤</Text>
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text style={[Typography.headline, { color: Colors.textPrimary }]}>Start recording</Text>
                <Text style={[Typography.subheadline, { marginTop: 2 }]}>Let any part speak</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 }}>
              <TouchableOpacity style={styles.typeBtn} activeOpacity={0.7}><Text style={{ fontSize: 16 }}>✏️</Text></TouchableOpacity>
              <Text style={[Typography.caption, { color: Colors.textMuted, fontStyle: 'italic' }]}>"What's loud right now?"</Text>
            </View>
          </>
        )}
        {error && <Text style={[Typography.caption, { color: Colors.error, marginTop: 8 }]}>{error}</Text>}
      </View>
      <TouchableOpacity style={styles.briefCard} activeOpacity={0.7}>
        <View style={styles.briefDecor}>
          <View style={[styles.briefGlow, { backgroundColor: (insight as any).accent || (insight as any).accentColor || Colors.accent }]} />
        </View>
        <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary, marginBottom: 6 }]}>TODAY'S BRIEF</Text>
        <Text style={[Typography.title2, { fontSize: 20 }]}>{insight.title}</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          {(insight.parts || []).map((pid: string) => {
            const p = partById(pid);
            if (!p) return null;
            return <View key={pid} style={[styles.partChip, { backgroundColor: p.color + '28' }]}><View style={[styles.partChipDot, { backgroundColor: p.color }]} /><Text style={[Typography.captionBold, { color: p.color }]}>{p.name}</Text></View>;
          })}
        </View>
        <Text style={[Typography.subheadline, { marginTop: 8, color: Colors.textSecondary }]}>{insight.body}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.threadCard} activeOpacity={0.7}>
        <Text style={{ fontSize: 20, marginBottom: 6 }}>💡</Text>
        <Text style={[Typography.captionBold, { color: Colors.accent, letterSpacing: 1.5 }]}>CONTINUE YESTERDAY'S THREAD</Text>
        <Text style={[Typography.body, { marginTop: 6, color: Colors.textPrimary }]}>What did the Manager need you to know?</Text>
      </TouchableOpacity>
      <View style={styles.sectionHeader}>
        <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>RECENT ENTRIES</Text>
      </View>
      {entries.slice(0, 3).map((entry) => (
        <View key={entry.id} style={styles.entryCard}>
          <View style={styles.entryMeta}>
            <Text style={Typography.journalTime}>{entry.date} · {entry.time}</Text>
          </View>
          <Text style={[Typography.journalBody, { marginTop: 4 }]}>{entry.snippet}</Text>
        </View>
      ))}
    </ScrollView>
    <Modal visible={paywallVisible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setPaywallVisible(false)}>
      <PaywallView onDismiss={() => setPaywallVisible(false)} />
    </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  homeHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 8 },
  logo: { width: 28, height: 28, borderRadius: 8, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  logoText: { fontFamily: Typography.title2.fontFamily, fontSize: 16, color: Colors.textOnPrimary },
  activityPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7, paddingHorizontal: 12,
    borderRadius: 999, backgroundColor: Colors.surfaceCard,
    boxShadow: '0 1px 2px rgba(46,59,42,0.06)', marginRight: 8,
  },
  activityDot: { width: 8, height: 8, borderRadius: 4 },
  activityPillLabel: { fontSize: 12.5, fontWeight: '600', color: Colors.textPrimary },
  activityBadge: {
    minWidth: 17, height: 17, borderRadius: 999, paddingHorizontal: 5,
    backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center',
  },
  activityBadgeText: { fontSize: 10, fontWeight: '700', color: Colors.white },
  greeting: { paddingHorizontal: 24, paddingBottom: 4 },
  sectionHeader: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 10 },
  inFlightList: { paddingHorizontal: 18, gap: 10 },
  recordingCard: { marginHorizontal: 18, marginTop: 18, marginBottom: 16, padding: 16, borderRadius: 18, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline, boxShadow: '0 4px 12px rgba(46,59,42,0.05)' },
  recordingRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  micBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 8px rgba(63,80,56,0.3)' },
  stopBtn: { width: 72, height: 72, borderRadius: 36, backgroundColor: Colors.error, alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(196,91,74,0.3)' },
  typeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 0.5, borderColor: Colors.hairline },
  briefCard: { marginHorizontal: 18, marginBottom: 14, padding: 18, borderRadius: 18, backgroundColor: Colors.surfaceCard, overflow: 'hidden', position: 'relative', borderWidth: 0.5, borderColor: Colors.hairline },
  briefDecor: { position: 'absolute', top: -40, right: -20, width: 160, height: 160, borderRadius: 80 },
  briefGlow: { width: '100%', height: '100%', borderRadius: 80, opacity: 0.08 },
  partChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  partChipDot: { width: 5, height: 5, borderRadius: 3 },
  threadCard: { marginHorizontal: 18, marginBottom: 16, padding: 18, borderRadius: 18, backgroundColor: Colors.accent + '18', borderWidth: 1, borderColor: Colors.accent + '33' },
  entryCard: { marginHorizontal: 18, marginBottom: 10, padding: 16, borderRadius: 14, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
  entryMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
```

- [ ] **Step 2: Verify compile**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1 | head -30
```

- [ ] **Step 3: Commit**

```bash
git add goodparts-mobile/app/(tabs)/journal.tsx
git commit -m "feat: integrate PipelineBanner and Activity pill into journal home"
```

---

### Task 9: Verify full app compiles

- [ ] **Step 1: Full typecheck**

```bash
cd goodparts-mobile && npx tsc --noEmit --pretty 2>&1
```

Expected: zero type errors. Fix any issues found.

- [ ] **Step 2: Run expo-doctor**

```bash
cd goodparts-mobile && npx expo-doctor 2>&1
```

Expected: all checks pass.

- [ ] **Step 3: Commit any fixes**

```bash
git add -A && git commit -m "chore: fix type errors and lint issues"
```
