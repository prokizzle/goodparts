# Pipeline Activity — Design

**Date**: 2026-06-02
**Source**: GoodParts V2 handoff (`pipeline-*.jsx`, `Pipeline Activity.html`)

## Overview

Add a Pipeline Activity feature showing real-time background job status. A TendingBanner
surfaces live pipeline state on the Journal home, and a full Activity screen provides
queue + detail views for all async/cloud jobs (entry analysis, digests, refinement,
longitudinal scans).

## Navigation

- **Journal home top-right** — activity pill with pulsing dot + live count badge
- **TendingBanner tap** (on Journal home) — pushes Activity screen
- **Activity pill tap** — pushes Activity screen
- **Activity screen** — owns internal stack: Home → Queue → Detail
- 5 tabs unchanged: Journal, Parts, Mentions, Insights, You

```
Journal home ──tap banner/pill──→ Activity/Home
                                    ├── tap card ──→ Activity/Detail
                                    └── "Queue" btn ──→ Activity/Queue
```

## Data

### `usePipelineJobs()` hook (new, in journalStore)

Derives "job" objects from `FSEntry` + `pipelineStatuses` map.
Auto-starts `watchPipeline()` for all in-flight entries.

```typescript
interface PipelineJob {
  id: string;                    // entry id or synthetic job id
  type: 'entry' | 'digest' | 'insights' | 'refinement' | 'longitudinal';
  title: string;
  sub?: string;                  // e.g. "Voice · 3:42"
  entryHint?: string;            // e.g. "Wed · 7:12am"
  state: 'running' | 'queued' | 'paused' | 'done' | 'failed';
  stageIndex: number;            // current stage in the pipeline
  stageKey?: string;             // firestore status field value
  stageProgress: number;         // 0–1 progress within current stage
  subIndex: number;              // sub-step index
  startedAt?: number;            // ms timestamp
  finishedAt?: number;
  error?: string;
  failedStage?: string;
  settle?: string[];            // part IDs for completed job celebration
}
```

### Stage definitions (port from pipeline-data.jsx)

9 stages: received → transcribing → cleaning → analyzing → detecting_persons
        → mapping → forecasting → synthesizing → enriched

Each with: `key`, `gentle` label, `tech` label, `fn` (cloud function), `icon`, `tone` color, `sub[]` steps.

Job-type stages: entry/reanalysis uses ENTRY_STAGES, insights uses INSIGHT_STAGES, etc.

## Components

### 1. `PipelineBanner` (shared: Journal home + Activity home)

States:
- **Idle**: check icon, "All settled — Nothing is processing right now"
- **Active**: breathing constellation of running job dots, "Tending N things — {stage1} · {stage2}", aggregate progress bar with per-job tracks
- **Failed (no running)**: "N jobs need you", tap to resolve

Tapping always navigates to Activity/Home.

### 2. `ProcessingEntryCard` (Journal home + Activity home)

Card for a single in-flight entry:
- Entry hint (date/time) + voice badge (wave icon + duration)
- Snarky progress line ("Still gathering what came up in this entry…")
- Stage progress bar with tone color
- Failed state: error border + "This one is waiting on you" message
- Tap → Activity/Detail for that job

### 3. Activity/Home screen (`app/activity.tsx`)

- Top bar: "g" logo + Activity pill (dot + count)
- Greeting: "Hello, friend." + date
- TendingBanner
- "What's tending now" section: cards for ALL job types (entries, digests, insights, refinements)
- Tap any card → push to Detail
- "Activity" button → push to Queue

### 4. Activity/Queue screen (`app/activity/queue.tsx`)

- Grouped list by state: Working / Waiting / Complete
- Each job row: type badge, title, stage status, progress
- Tap → push to Detail

### 5. Activity/Detail screen (`app/activity/[id].tsx`)

- Header: type badge + title + status chip
- Live status banner: icon, status text, %, elapsed time, overall progress bar
- **Running**: animated pipeline spine with StageGlyph nodes, connectors, sub-steps
- **Failed**: error message card + "Try again" / "Type it out" buttons
- **Done**: celebration card + part chips + "View the entry" CTA
- "Under the hood" technical footnote (expandable)

### 6. Animation primitives

- `pl-sweep`: horizontal gradient shimmer across active cards (CSS linear-gradient translate)
- `pl-breathe-soft`: radial pulse background
- `pl-breathe-dot`: scale + opacity pulse for constellation dots
- `pl-travel`: vertical gradient travel along connector tracks
- StageGlyph: circle with icon + status-dependent styling (done=check, active=animated, upcoming=ghosted)

Animations respect `reduceMotion` (use `AccessibilityInfo` on native).

## Journal home integration

TendingBanner inserted between greeting section and recording card.
"In-flight entries" section below banner, above Recent Entries.
Both sections hidden when nothing is processing (returns to current clean layout).

## File plan

```
goodparts-mobile/
  src/
    data/
      pipeline.ts              # stage definitions, job types, helpers (from pipeline-data.jsx)
    hooks/
      usePipelineJobs.ts       # derives jobs from journalStore entries + pipelineStatuses
    components/
      PipelineBanner.tsx        # TendingBanner shared component
      ProcessingEntryCard.tsx   # in-flight entry card
      PipelineTrack.tsx         # stage progress bar
      StageGlyph.tsx            # stage icon node
      JobTypeBadge.tsx          # type icon badge
      JobStateChip.tsx          # state label chip
  app/
    activity.tsx                 # Activity/Home (stack layout parent)
    activity/
      queue.tsx                  # Queue full list
      [id].tsx                   # Job Detail pipeline spine
  app/(tabs)/
    journal.tsx                  # adds TendingBanner + Activity pill
    _layout.tsx                  # unchanged (5 tabs)
```

## Non-entry job types

Non-entry jobs (digest, insights, refinement, longitudinal) currently have no
Firestore representation. Start with placeholder types in the data model.
When the corresponding Cloud Functions begin writing job documents to Firestore
under `users/{uid}/jobs/{jobId}`, the hook will pick them up.

For now, show non-entry jobs as "Coming soon" cards or populate from seed data
for demo. Exact implementation deferred to a follow-up PR after Cloud Functions
are deployed.

## What we skip from the handoff

- Client-side simulation engine (`usePipelineJobs` reads Firestore, not a timer)
- Tweaks panel (design-time controls)
- Dark mode toggle (already in Settings)
- Static seed data (use store data, seed only non-entry types for demo)
- iOS device frame wrapper
- `pipeline.css` animations → reimplement in RN Animated/Reanimated
