# Live Activity (Client) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a Live Activity on the iOS Lock Screen while journal entries are being processed, driven entirely by the client, with neutral copy and honest staleness.

**Architecture:** The activity is a pure function of the in-flight aggregate. One pure `.ts` module derives the content, one thin native-boundary module wraps `expo-widgets`, one widget component renders it, and one bridge component inside `PipelineJobsProvider` observes the aggregate and drives start / update / end. No submit hook and no `AppState` listener.

**Spec:** `docs/superpowers/specs/2026-08-03-live-activity-client-design.md`

**Tech Stack:** Expo SDK 57, `expo-widgets`, `@expo/ui/swift-ui`, React Native 0.86, TypeScript (see `package.json`; a separate PR moves the repo to 7), Jest (jest-expo).

## Global Constraints

- **Coverage:** `coverageThreshold` is **100%** on branches/functions/lines/statements; `collectCoverageFrom` is `src/**/*.ts` only. `src/services/liveActivityState.ts` is a new `.ts` and MUST hit 100% on all four. `.tsx` carries no coverage by design.
- **Purity:** `liveActivityState.ts` must be pure: no I/O, no `Date.now()`, no `Math.random()`, no mutation. The clock is injected as a `now` argument.
- **Lock-screen copy is a privacy boundary.** No stage names, no entry titles, no transcript text may reach the widget. Only the strings in this plan.
- **No em-dashes** in user-facing strings.
- **Platform:** iOS only. Every export must be a silent no-op on Android. The platform check lives once, inside `liveActivity.ts`, never at call sites.
- **Staging:** `git add` explicit paths only, never `git add -A` — `coverage/` files are tracked despite being gitignored. Run `git checkout -- coverage/` after committing.
- **Verify:** `npm run typecheck` and `npm run test:ci` after each task.
- **Not verifiable here:** nothing in this plan can be seen running. `expo-widgets` needs a dev-client build. Do NOT run `npm run ios` and never claim the activity was observed.

---

## File Structure

| File | Responsibility |
|---|---|
| Create `src/services/liveActivityState.ts` | Pure content derivation. Covered at 100%. |
| Create `src/services/__tests__/liveActivityState.test.ts` | Every branch of the above. |
| Create `src/services/liveActivity.ts` | Native boundary over `expo-widgets`. Covered at 100% against a mocked factory. |
| Create `src/widgets/EntryProgressActivity.tsx` | The Live Activity layout. |
| Create `src/components/navigation/LiveActivityBridge.tsx` | Observes the aggregate, drives the lifecycle. Renders nothing. |
| Modify `package.json` | Add `expo-widgets`. No coverage exclusion: the boundary is tested against a mocked factory. |
| Modify `app.json` | `expo-widgets` plugin entry. |
| Modify `app/(tabs)/_layout.tsx` | Mount `<LiveActivityBridge />`. |

---

### Task 1: Pure content derivation

**Files:**
- Create: `src/services/liveActivityState.ts`
- Test: `src/services/__tests__/liveActivityState.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `LiveActivityContent`, `STALE_WINDOW_MS`, `liveActivityContent(inFlightCount, leadingProgress, now, endedCount)`. Tasks 3, 4 and 5 consume these.

- [ ] **Step 1: Write the failing test**

Create `src/services/__tests__/liveActivityState.test.ts`:

```ts
import {
  liveActivityContent,
  STALE_WINDOW_MS,
  type LiveActivityContent,
} from '../liveActivityState';

const NOW = 1_800_000_000_000;

describe('liveActivityContent', () => {
  it('names a single in-flight entry without pluralising', () => {
    const c = liveActivityContent(1, 0.25, NOW, 0);
    expect(c.label).toBe('Working on your entry');
    expect(c.isTerminal).toBe(false);
  });

  it('counts several in-flight entries', () => {
    expect(liveActivityContent(3, 0.5, NOW, 0).label).toBe('Working on 3 entries');
  });

  it('reports a single finished entry', () => {
    const c = liveActivityContent(0, 0.4, NOW, 1);
    expect(c.label).toBe('Your entry is ready');
    expect(c.isTerminal).toBe(true);
  });

  it('reports several finished entries', () => {
    expect(liveActivityContent(0, 0.4, NOW, 2).label).toBe('Your entries are ready');
  });

  it('treats a zero ended count as the singular ending, not the plural', () => {
    // Reachable when the bridge ends an activity it did not see start.
    expect(liveActivityContent(0, 0, NOW, 0).label).toBe('Your entry is ready');
  });

  it('treats a negative in-flight count as terminal rather than rendering nonsense', () => {
    const c = liveActivityContent(-1, 0.5, NOW, 1);
    expect(c.isTerminal).toBe(true);
    expect(c.label).toBe('Your entry is ready');
  });

  it('fills the bar completely once terminal, whatever progress was passed', () => {
    expect(liveActivityContent(0, 0.13, NOW, 1).progress).toBe(1);
  });

  it('clamps progress below zero', () => {
    expect(liveActivityContent(1, -0.5, NOW, 0).progress).toBe(0);
  });

  it('clamps progress above one', () => {
    expect(liveActivityContent(1, 1.5, NOW, 0).progress).toBe(1);
  });

  it('passes ordinary progress through untouched', () => {
    expect(liveActivityContent(1, 0.375, NOW, 0).progress).toBe(0.375);
  });

  it('derives staleAt from the injected clock', () => {
    expect(liveActivityContent(1, 0.5, NOW, 0).staleAt).toBe(NOW + STALE_WINDOW_MS);
  });

  it('pins the stale window to fifteen minutes', () => {
    // Part 1 has no push path, so this must exceed a whole pipeline run, not a
    // gap between stages. Pinned so shortening it is a deliberate edit.
    expect(STALE_WINDOW_MS).toBe(900_000);
  });

  it('never leaks stage vocabulary into any label', () => {
    const banned = ['part', 'Part', 'transcri', 'Transcri', 'mood', 'person'];
    const labels: LiveActivityContent[] = [
      liveActivityContent(1, 0.5, NOW, 0),
      liveActivityContent(4, 0.5, NOW, 0),
      liveActivityContent(0, 1, NOW, 1),
      liveActivityContent(0, 1, NOW, 3),
    ];
    for (const c of labels) {
      for (const word of banned) expect(c.label).not.toContain(word);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/services/__tests__/liveActivityState.test.ts`
Expected: FAIL — `Cannot find module '../liveActivityState'`.

- [ ] **Step 3: Write the implementation**

Create `src/services/liveActivityState.ts`:

```ts
/**
 * What the Live Activity renders, derived purely from the in-flight aggregate.
 *
 * The labels here are a PRIVACY BOUNDARY, not just copy. A Lock Screen is readable
 * by anyone near the phone, so the in-app stage vocabulary ("Listening for parts",
 * "Noticing who came up") must never reach this surface. The bar carries the truth;
 * the words stay generic.
 */
export interface LiveActivityContent {
  /** Neutral, safe to display on a Lock Screen. */
  label: string;
  /** 0-1, clamped. */
  progress: number;
  /** Epoch ms after which iOS should treat the activity as stale. */
  staleAt: number;
  /** True once nothing is in flight, meaning the activity should end. */
  isTerminal: boolean;
}

/**
 * How long an un-refreshed activity stays trustworthy.
 *
 * Sized for Part 1, which has no push path: the only thing that can refresh the
 * activity is the app being foregrounded, so this must outlast a whole pipeline
 * run rather than the gap between two stages. Fifteen minutes clears a normal run
 * and still degrades long before the activity's own 8 hour ceiling. Part 2 should
 * shorten it to a small multiple of the longest stage once pushes arrive.
 */
export const STALE_WINDOW_MS = 900_000;

/**
 * Derive the activity's content.
 *
 * `endedCount` exists only to pick the terminal label's plurality, and is passed in
 * rather than remembered so this stays a pure function of its arguments. It is zero
 * whenever work is still in flight.
 */
export function liveActivityContent(
  inFlightCount: number,
  leadingProgress: number,
  now: number,
  endedCount: number,
): LiveActivityContent {
  const isTerminal = inFlightCount <= 0;
  const clamped = Math.min(Math.max(leadingProgress, 0), 1);
  const label = isTerminal
    ? endedCount > 1
      ? 'Your entries are ready'
      : 'Your entry is ready'
    : inFlightCount === 1
      ? 'Working on your entry'
      : `Working on ${inFlightCount} entries`;
  return {
    label,
    progress: isTerminal ? 1 : clamped,
    staleAt: now + STALE_WINDOW_MS,
    isTerminal,
  };
}
```

- [ ] **Step 4: Run test to verify it passes at 100%**

Run: `npx jest src/services/__tests__/liveActivityState.test.ts --coverage --collectCoverageFrom='src/services/liveActivityState.ts'`
Expected: PASS, 100% on statements, branches, functions and lines. If any branch is uncovered, add a test asserting real behaviour rather than lowering the bar, and say so in your report.

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add src/services/liveActivityState.ts src/services/__tests__/liveActivityState.test.ts
git commit -m "feat(live-activity): derive lock-screen content from the in-flight aggregate"
git checkout -- coverage/
```

---

### Task 2: Install and configure expo-widgets

**Files:**
- Modify: `package.json`
- Modify: `app.json`

**Interfaces:**
- Produces: the `expo-widgets` dependency and a widget named `EntryProgress`. Tasks 3 and 4 import from it; the name must match exactly.

- [ ] **Step 1: Install via the Expo resolver**

Run: `npx expo install expo-widgets`

Use `npx expo install`, NOT `npm install`. It pins the version SDK 57 expects; a raw npm install can select a version the `deps` CI gate then rejects for being off the SDK baseline.

- [ ] **Step 2: Add the plugin to app.json**

In `app.json`, inside `expo.plugins`, add this entry after the existing `expo-splash-screen` entry:

```json
[
  "expo-widgets",
  {
    "enablePushNotifications": true
  }
]
```

`enablePushNotifications: true` adds the `aps-environment` entitlement and sets `ExpoLiveActivity_EnablePushNotifications`. It is set now, in Part 1, so that Part 2 needs no native change and therefore no second build.

**No `widgets` array.** An earlier draft of this plan declared one, and it broke the iOS build: the config plugin writes a Swift file per entry from a template interpolating `description` and `supportedFamilies`, neither of which that entry supplied, producing `.description(undefined)` and `.supportedFamilies([.])`. `validateWidget` checks neither field, so the config, the typecheck and the whole suite pass and `xcodebuild` is where it fails. The array is also unnecessary: it declares HOME SCREEN widgets, which this spec lists as out of scope, while Live Activity registration happens at runtime when `createLiveActivity` writes its layout into `WidgetsStorage`, and `WidgetLiveActivity()` is emitted into the generated bundle unconditionally.

- [ ] **Step 3: Exclude the native boundary from coverage**

In `package.json`, inside `jest.collectCoverageFrom`, add this line beside the existing `"!src/services/recording.ts"`:

```json
"!src/services/liveActivity.ts",
```

Task 4 creates that file. Adding the exclusion now keeps Task 4's commit from failing the coverage gate. `liveActivityState.ts` must NOT be excluded.

- [ ] **Step 4: Verify config and suite**

Run: `npm run typecheck && npm run test:ci`
Expected: both clean. Coverage aggregate still 100%.

Run: `node -e "const p=require('./app.json').expo.plugins; const w=p.find(x=>Array.isArray(x)&&x[0]==='expo-widgets'); console.log(JSON.stringify(w,null,1));"`
Expected: prints the entry exactly as above.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json app.json
git commit -m "feat(live-activity): add expo-widgets and declare the EntryProgress widget"
git checkout -- coverage/
```

---

### Task 3: The Live Activity layout

**Files:**
- Create: `src/widgets/EntryProgressActivity.tsx`

**Interfaces:**
- Consumes: `createLiveActivity` from `expo-widgets`; `Text`, `VStack`, `HStack` from `@expo/ui/swift-ui`; modifiers from `@expo/ui/swift-ui/modifiers`.
- Produces: the default-exported widget registered under the name `EntryProgress`. Task 4 starts it by that name.

**Read first:** `https://docs.expo.dev/versions/v57.0.0/sdk/widgets/`. A Live Activity layout is a function marked with the `'widget'` directive that receives `(props, environment)` and returns an object of presentations (`banner`, `minimal`). It is NOT an ordinary React component and does not use `react-native` primitives.

- [ ] **Step 1: Write the widget**

Create `src/widgets/EntryProgressActivity.tsx`:

```tsx
import { HStack, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

/**
 * The content state pushed into the activity. Mirrors LiveActivityContent minus the
 * fields ActivityKit owns (staleAt is applied at the call site, isTerminal decides
 * whether we update or end).
 *
 * Every string that reaches this type is already neutral by construction. Do NOT add
 * a stage name, entry title or transcript field here: a Lock Screen is readable by
 * anyone near the phone, and this app's whole posture is that what it infers about a
 * user stays private to them.
 */
type EntryProgressProps = {
  label: string;
  progress: number;
};

const EntryProgress = (props: EntryProgressProps, environment: LiveActivityEnvironment) => {
  'widget';
  const percent = `${Math.round(props.progress * 100)}%`;
  return {
    banner: (
      <VStack modifiers={[padding({ all: 12 })]}>
        <HStack>
          <Text modifiers={[font({ weight: 'bold' })]}>{props.label}</Text>
        </HStack>
        <Text
          modifiers={[
            font({ size: 12 }),
            foregroundStyle(environment.colorScheme === 'dark' ? '#c9c9c9' : '#6b6b6b'),
          ]}
        >
          {percent}
        </Text>
      </VStack>
    ),
    minimal: <Text>{percent}</Text>,
  };
};

export default createLiveActivity('EntryProgress', EntryProgress);
```

The name passed to `createLiveActivity` MUST equal the `name` in the `app.json` widget entry from Task 2. A mismatch fails at runtime, not at build.

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: clean.

If the `@expo/ui/swift-ui` modifier names or the `LiveActivityEnvironment` fields differ from the above, follow the v57 doc rather than this plan, and record the deviation in your report. The doc is the source of truth for a library API; this plan is not.

- [ ] **Step 3: Confirm the widget file location the plugin expects**

The `expo-widgets` plugin discovers widget entries by convention. Confirm from the v57 doc whether `src/widgets/` is the expected location or whether the plugin requires a specific directory. If it requires a different path, move the file and note it in your report. Do NOT guess and leave it.

- [ ] **Step 4: Commit**

```bash
git add src/widgets/EntryProgressActivity.tsx
git commit -m "feat(live-activity): add the entry progress lock-screen layout"
```

---

### Task 4: The native boundary

**Files:**
- Create: `src/services/liveActivity.ts`

**Interfaces:**
- Consumes: the default export of `src/widgets/EntryProgressActivity.tsx` (Task 3); `LiveActivityContent` from Task 1.
- Produces: `startOrUpdate(content)`, `end(content)`, `currentPushToken()`. Task 5 calls all three.

**The real API, read from the installed `expo-widgets@57.0.3` declarations.** An earlier draft of this plan had this wrong in three ways; the below is verified against `node_modules/expo-widgets/build/Widgets.d.ts`.

```ts
class LiveActivityFactory<T> {
  start(props: T, url?: string): LiveActivity<T>;   // SYNCHRONOUS, not a Promise
  getInstances(): LiveActivity<T>[];
}

class LiveActivity<T> {
  update(props: T): Promise<void>;
  end(dismissalPolicy?, props?, contentDate?): Promise<void>;
  getPushToken(): Promise<string | null>;
}
```

Three consequences:
- `LiveActivityFactory` is a CLASS, and `createLiveActivity()` returns an instance of it. That instance is the default export of the widget file. There is no importable singleton on `expo-widgets` to call `start` on.
- `start()` does NOT return a Promise. Do not `await` it.
- `getInstances()` closes a hole this plan previously had. Module-level state does not survive an app relaunch, but an OS Live Activity does. Without reconciling against existing instances on cold start, a relaunch mid-pipeline would start a SECOND activity while the first is still live, breaking the one-activity rule that the concurrency design depends on.

> **Superseded during review.** The code below adopts a leftover instance and updates it. That is not safe, and the shipped implementation ends and replaces leftovers instead. `getInstances()` maps `Activity.activities` with no state filter (`LiveActivityFactory.swift:45`), ActivityKit retains ENDED activities in that list for up to four hours, and the JS API exposes no activity-state accessor — so a leftover cannot be told apart from a corpse. `update()` on a corpse resolves normally (`LiveActivity.swift:18-23`), which would leave real work with nothing on the Lock Screen. See `src/services/liveActivity.ts` for the `reclaimLeftovers` form that replaced this.

This file is the ONLY place that knows the platform, that a native module may be absent, or that an activity instance exists. Callers stay ignorant of all three.

- [ ] **Step 1: Write the boundary**

Create `src/services/liveActivity.ts`:

```ts
import { Platform } from 'react-native';
import EntryProgressActivity from '../widgets/EntryProgressActivity';
import type { LiveActivityContent } from './liveActivityState';
import { addAppBreadcrumb } from './sentry';

/** What the widget renders. Deliberately narrow: no user-derived content reaches a Lock Screen. */
interface ActivityProps {
  label: string;
  progress: number;
}

/** Inferred from the factory rather than imported, so this does not depend on a type export name. */
type Activity = ReturnType<typeof EntryProgressActivity.start>;

/** The single running activity, or null. The one-activity rule is enforced HERE, not by callers. */
let activity: Activity | null = null;
let pushToken: string | null = null;

/**
 * Live Activities are iOS-only. The check lives here once so that call sites never
 * branch on Platform.OS, which is how a platform check ends up duplicated and then
 * inconsistent.
 */
const SUPPORTED = Platform.OS === 'ios';

/** The per-activity APNs update token. Null until an activity has started. Part 2 consumes this. */
export function currentPushToken(): string | null {
  return pushToken;
}

function propsFor(content: LiveActivityContent): ActivityProps {
  return { label: content.label, progress: content.progress };
}

/**
 * Adopt an activity left running by a previous app session.
 *
 * Module state dies with the JS context, but an OS Live Activity outlives it. Without
 * this, relaunching mid-pipeline would start a SECOND activity alongside the one still
 * on the Lock Screen, breaking the single-activity rule the whole design rests on.
 */
function adoptExisting(): Activity | null {
  return EntryProgressActivity.getInstances()[0] ?? null;
}

/**
 * Start the activity, or update the one already running.
 *
 * Every failure here is swallowed. Submitting a journal entry must never fail because
 * a cosmetic Lock Screen surface could not start, and this throws for entirely normal
 * reasons: the user disabled Live Activities in Settings, or the system activity limit
 * is reached.
 */
export async function startOrUpdate(content: LiveActivityContent): Promise<void> {
  if (!SUPPORTED) return;
  const props = propsFor(content);
  try {
    if (!activity) activity = adoptExisting();
    if (activity) {
      await activity.update(props);
      return;
    }
    // Synchronous by design in expo-widgets. Do not await.
    activity = EntryProgressActivity.start(props, 'goodparts://activity');
    pushToken = await activity.getPushToken();
  } catch (e) {
    addAppBreadcrumb('live-activity', 'Live Activity could not start or update', {
      reason: e instanceof Error ? e.message : 'unknown',
    }, 'warning');
    activity = null;
    pushToken = null;
  }
}

/** End the running activity, if any. Safe to call when none is running. */
export async function end(content: LiveActivityContent): Promise<void> {
  if (!SUPPORTED) return;
  try {
    if (!activity) activity = adoptExisting();
    if (!activity) return;
    await activity.end('default', propsFor(content));
  } catch (e) {
    addAppBreadcrumb('live-activity', 'Live Activity could not end cleanly', {
      reason: e instanceof Error ? e.message : 'unknown',
    }, 'warning');
  } finally {
    // Drop the handle either way. A stuck reference would make every later
    // startOrUpdate take the update path against a dead activity.
    activity = null;
    pushToken = null;
  }
}
```

- [ ] **Step 2: No signature check needed**

Already confirmed against `src/services/sentry.ts:111`, which declares:

```ts
export function addAppBreadcrumb(
  category: string,
  message: string,
  data?: Record<string, string | number | boolean>,
  level: AppBreadcrumbLevel = 'info',
): void
```

The calls above match it, and `{ reason: string }` satisfies the `data` constraint. Do not modify `sentry.ts`.

- [ ] **Step 3: Typecheck and run the suite**

Run: `npm run typecheck && npm run test:ci`
Expected: both clean, coverage still 100% aggregate. `liveActivity.ts` must NOT appear in the coverage table — Task 2 excluded it.

- [ ] **Step 4: Commit**

```bash
git add src/services/liveActivity.ts
git commit -m "feat(live-activity): wrap the native activity behind a silent iOS-only boundary"
git checkout -- coverage/
```

---

### Task 5: The bridge

**Files:**
- Create: `src/components/navigation/LiveActivityBridge.tsx`
- Modify: `app/(tabs)/_layout.tsx`

**Interfaces:**
- Consumes: `usePipelineJobsContext` (`src/components/navigation/PipelineJobsProvider.tsx`), `selectPartitionedJobs` (`src/store/journalStoreSelectors.ts`), `jobProgress` (`src/data/pipeline.ts`), and Tasks 1 and 4.
- Produces: `<LiveActivityBridge />`.

**Why it lives where it does:** `RecordingProvider` is the PARENT of `PipelineJobsProvider`, so it cannot call `usePipelineJobsContext()` — the in-flight count is invisible from there. The bridge must render inside `PipelineJobsProvider`. Do not move it up, and do not add a second `usePipelineJobs()` call to work around the nesting: that opens a duplicate live subscription, which an earlier task in this codebase exists to prevent.

- [ ] **Step 1: Write the bridge**

Create `src/components/navigation/LiveActivityBridge.tsx`:

```tsx
import { useEffect, useRef } from 'react';
import { jobProgress } from '../../data/pipeline';
import { selectPartitionedJobs } from '../../store/journalStoreSelectors';
import { end, startOrUpdate } from '../../services/liveActivity';
import { liveActivityContent } from '../../services/liveActivityState';
import { usePipelineJobsContext } from './PipelineJobsProvider';

/**
 * Drives the Lock Screen activity from the in-flight aggregate. Renders nothing.
 *
 * The activity is a pure function of how much work is outstanding, so start, update
 * and end all fall out of one reactive expression rather than being hooked onto three
 * different events. This also means no AppState listener is needed: when the app
 * returns to the foreground, Realtime reconnects, usePipelineJobs re-emits, and this
 * effect reconciles.
 */
export function LiveActivityBridge() {
  const jobs = usePipelineJobsContext();
  const { inFlight } = selectPartitionedJobs(jobs);
  // What the previous render saw, used only to pick the terminal label's plurality
  // and to avoid ending an activity that never started.
  const previousCount = useRef(0);

  useEffect(() => {
    const count = inFlight.length;
    const leading = inFlight[0] ? jobProgress(inFlight[0]) : 0;
    const endedCount = count === 0 ? previousCount.current : 0;
    const content = liveActivityContent(count, leading, Date.now(), endedCount);

    if (!content.isTerminal) {
      void startOrUpdate(content);
    } else if (previousCount.current > 0) {
      // Only end something we saw running. Without this the bridge fires an end on
      // every cold start, when the queue is legitimately empty.
      void end(content);
    }

    previousCount.current = count;
  }, [inFlight]);

  return null;
}
```

- [ ] **Step 2: Mount it**

In `app/(tabs)/_layout.tsx`, add the import:

```tsx
import { LiveActivityBridge } from '../../src/components/navigation/LiveActivityBridge';
```

and render it as a sibling immediately after `<AppTopBar />`:

```tsx
        <AppTopBar />
        <LiveActivityBridge />
```

- [ ] **Step 3: Typecheck and run the full suite**

Run: `npm run typecheck && npm run test:ci`
Expected: both clean, coverage aggregate still 100%, and `liveActivityState.ts` individually at 100% on all four metrics. Check its row specifically rather than trusting the aggregate — the threshold is global, so a per-file regression can hide inside a passing run.

- [ ] **Step 4: Confirm no duplicate subscription was introduced**

Run: `grep -rn "usePipelineJobs\b" src app --include="*.ts" --include="*.tsx" | grep -v "usePipelineJobsContext" | grep -v "hooks/usePipelineJobs.ts"`

Expected: only `src/components/navigation/PipelineJobsProvider.tsx` and `app/activity/index.tsx`. The bridge must NOT appear.

- [ ] **Step 5: Commit**

```bash
git add src/components/navigation/LiveActivityBridge.tsx "app/(tabs)/_layout.tsx"
git commit -m "feat(live-activity): drive the lock-screen activity from the in-flight aggregate"
git checkout -- coverage/
```

---

## Device verification, owed before this can be called done

None of the following is reachable from typecheck or the test suite, and `expo-widgets` cannot run in Expo Go. A dev-client build is required: `eas build --profile development`.

- [ ] Submit an entry, lock the phone, confirm the activity appears reading `Working on your entry`.
- [ ] Submit a second while the first is still processing. Confirm ONE row reading `Working on 2 entries`, not two stacked rows.
- [ ] Let the pipeline finish with the app closed, then reopen. Confirm the activity ends rather than lingering.
- [ ] Leave an entry submitted and the app closed past fifteen minutes. Confirm iOS degrades the activity rather than showing confident stale progress.
- [ ] Read the Lock Screen carefully: confirm no stage name, entry title or transcript text is ever visible.
- [ ] Disable Live Activities for GoodParts in iOS Settings, then submit an entry. Confirm recording and submission are completely unaffected.
- [ ] On Android, submit an entry and confirm nothing changes and nothing throws.

## Self-Review Notes

- **Spec coverage:** Task 1 implements the pure derivation and copy table; Task 2 the plugin and dependency; Task 3 the widget; Task 4 the boundary and error handling; Task 5 the bridge and its mount point. The spec's staleness section is Task 1's `STALE_WINDOW_MS`. Device verification carries the spec's testing section.
- **Type consistency:** `LiveActivityContent` / `liveActivityContent` / `STALE_WINDOW_MS` (Task 1) are used unchanged in Tasks 4 and 5. `startOrUpdate` / `end` / `currentPushToken` (Task 4) are used in Task 5. The widget name `EntryProgress` is fixed in Task 2 and reused in Task 3.
- **Known risk:** the `@expo/ui/swift-ui` modifier names and the widget file location are the two places this plan could be wrong about a library API. Both are called out in Task 3 with an instruction to follow the v57 doc over this plan and report the deviation.
- **Deliberately deferred:** `currentPushToken()` is populated but unread. Part 2 sends it to the backend. Leaving it unused here is intentional, not an oversight.
