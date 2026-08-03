# Live Activity, Part 1: Client — Design

**Status:** implemented, pending device verification
**Scope:** the `goodparts` client only. Part 2 (backend push) is a separate spec.
**Repos touched:** `goodparts`

## Why

The entry pipeline runs server-side on Cloud Run and survives app termination. Every surface that reports its progress today — the in-feed row, the peek strip, the activity drawer — lives inside the app, so the moment a user locks their phone the work becomes invisible while it continues. A Live Activity is the one surface that can honestly say "this is still happening with the app closed."

This spec covers the client half: a Live Activity that starts when an entry is submitted, shows aggregate progress for everything in flight, and ends when the work drains or the app next sees an empty queue. It is shippable and useful on its own. It is not yet live-updating while backgrounded — that is Part 2.

## Decisions already made

| Question | Decision |
|---|---|
| Update model | Stage-by-stage push updates (Part 2). Part 1 starts and ends locally. |
| Where the APNs key lives | A Supabase Edge Function, not the worker (Part 2). |
| Lock-screen copy | Neutral. `Working on your entry`. No IFS vocabulary leaves the app. |
| Concurrency | ONE activity representing all in-flight entries, with a count. |
| Lifecycle ownership | Client starts and ends; server updates (Part 2). |

### Why the copy is neutral

The in-app stage names are `Listening for parts`, `Noticing who came up`, `Weaving connections`. A lock screen is readable by anyone near the phone. This is a journaling app about a user's inner life whose privacy posture is a product differentiator, so the visible text stays generic while the progress bar stays truthful. The specific vocabulary remains available in-app, where it is already behind whatever lock the device has.

### Why one activity, not one per entry

Recording a new entry while a previous one is still processing is the normal case, not an edge case: the pipeline runs for minutes and nothing blocks a new take. Per-entry activities would stack several rows on the lock screen reading the identical neutral copy, indistinguishable from one another. One activity carrying a count mirrors the in-app peek strip, which already shows the leading job plus a total.

## Architecture

The activity is a **pure function of the in-flight aggregate**, so one component observes that aggregate and drives the whole lifecycle. There is no submit-time hook and no separate foreground reconcile.

```
app/(tabs)/_layout.tsx
  RecordingProvider
    └─ PipelineJobsProvider          ← owns the single usePipelineJobs() subscription
         ├─ AppTopBar
         ├─ LiveActivityBridge       ← NEW. renders nothing.
         │    observes selectPartitionedJobs(usePipelineJobsContext())
         │      inFlightCount > 0, none running → start(...) ──▶ getPushToken() ──▶ registerToken()
         │      inFlightCount > 0, one running  → update(...)
         │      inFlightCount === 0             → end(...)
         └─ Tabs
```

**Why a bridge rather than hooking submit.** `RecordingProvider` is the *parent* of `PipelineJobsProvider`, so it cannot call `usePipelineJobsContext()` — the in-flight count is not visible from there. Placing the driver inside the provider's subtree makes the count available and collapses three separate concerns into one: start, update and end all fall out of the same reactive expression.

It also removes the need for an `AppState` foreground listener. When the app returns to the foreground, Realtime reconnects and `usePipelineJobs` re-emits, which re-renders the bridge, which reconciles. The existing subscription already carries the signal.

Part 2 adds the third path: the worker pushes updates to the captured token while the app is closed, and sends the terminal `event: "end"` when the aggregate drains. Nothing in Part 1 needs to change for that to work — the token is captured and registered here.

## File structure

| File | Responsibility |
|---|---|
| Create `src/services/liveActivityState.ts` | **Pure.** Derives content state from `(inFlightCount, leadingProgress, isTerminal)`. 100% coverage. |
| Create `src/services/__tests__/liveActivityState.test.ts` | Covers every branch of the above. |
| Create `src/services/liveActivity.ts` | **Impure boundary.** Wraps `expo-widgets`. Start / update / end / token capture. Covered at 100% against a mocked factory; NOT coverage-excluded. |
| Create `src/widgets/EntryProgressActivity.tsx` | The Live Activity itself, built from Expo UI components. |
| Create `src/components/navigation/LiveActivityBridge.tsx` | Renders nothing. Observes the in-flight aggregate and drives start / update / end. |
| Modify `app.json` | `expo-widgets` plugin entry with `enablePushNotifications: true`. |
| Modify `package.json` | Add `expo-widgets` (via `npx expo install`). |
| Modify `app/(tabs)/_layout.tsx` | Render `<LiveActivityBridge />` inside `PipelineJobsProvider`, beside `<AppTopBar />`. |

`RecordingProvider` is deliberately untouched. It cannot see the in-flight count from its position in the tree, and it does not need to.

## Interfaces

`src/services/liveActivityState.ts`:

```ts
/** What the Live Activity renders. Mirrors the widget's content-state shape. */
export interface LiveActivityContent {
  /** Neutral, lock-screen safe. Never contains IFS vocabulary. */
  label: string;
  /** 0-1, drives the bar. */
  progress: number;
  /** Epoch ms after which iOS should treat the activity as stale. */
  staleAt: number;
  /** True once nothing is in flight — the activity should end. */
  isTerminal: boolean;
}

export function liveActivityContent(
  inFlightCount: number,
  leadingProgress: number,
  now: number,
  /**
   * How many entries just finished, used only to pick the terminal label's
   * plurality. Zero whenever work is still in flight. Passed in rather than
   * remembered, so this stays a pure function of its arguments.
   */
  endedCount: number,
  /**
   * How many of the entries in this batch failed. A failure always wins over a
   * success in the terminal label, even when other entries finished cleanly.
   */
  failedCount: number,
): LiveActivityContent;
```

`src/services/liveActivity.ts`:

```ts
/** Start the activity, or update the running one. No-op off iOS or when unsupported. */
export async function startOrUpdate(content: LiveActivityContent): Promise<void>;

/** End the running activity, if any. Safe to call when none is running. */
export async function end(content: LiveActivityContent): Promise<void>;

/** The per-activity APNs update token, captured at start. Null until one exists. */
export function currentPushToken(): string | null;
```

## Copy

| Condition | Label |
|---|---|
| `inFlightCount === 1` | `Working on your entry` |
| `inFlightCount > 1` | `Working on ${inFlightCount} entries` |
| `inFlightCount === 0`, `failedCount > 0`, `endedCount <= 1` | `Your entry needs attention` |
| `inFlightCount === 0`, `failedCount > 0`, `endedCount > 1` | `Your entries need attention` |
| `inFlightCount === 0`, `failedCount === 0`, `endedCount <= 1` | `Your entry is ready` |
| `inFlightCount === 0`, `failedCount === 0`, `endedCount > 1` | `Your entries are ready` |

A failure always outranks a success in the terminal label, even when other entries in the same batch finished cleanly: a false "ready" about an entry that failed is the thing this design refuses to ship.

No em-dashes. No stage names. No entry titles or transcript excerpts — an entry title is derived from the transcript and would leak content.

## Staleness

Every content update carries `staleAt`, set to `now + STALE_WINDOW_MS` with `STALE_WINDOW_MS = 900_000` (15 minutes).

The number is chosen for Part 1's constraint, not Part 2's. With no push path, the only thing that can refresh the activity is the app being foregrounded, so the window has to exceed the whole pipeline rather than the gap between two stages. Fifteen minutes clears a normal run with room to spare, and still degrades well before the activity's own 8-hour ceiling. Part 2 should shorten it once pushes arrive on a known cadence, at which point the right value is a small multiple of the longest stage.

This matters more than it looks. Part 1 has no push path, so a user who submits an entry and never reopens the app would otherwise see `Working on your entry` on their lock screen indefinitely, long after the pipeline finished. A widget that confidently states something false is worse than no widget. `staleAt` is what is INTENDED to make the honest degradation automatic rather than dependent on the app being opened.

**Known limitation, not yet wired up:** `expo-widgets@57.0.3` hardcodes `staleDate: nil` at all three of its Swift call sites (start, update, end), and no `staleDate` parameter exists anywhere in its JS API. `staleAt` and `STALE_WINDOW_MS` are therefore computed and carried on every content update, but nothing in the current library version applies them, so iOS will NOT actually degrade a stale activity today. The value is kept (rather than deleted) so it is ready the moment a later `expo-widgets` release or the Part 2 push path can consume it. Device verification step 4 below should be read as "confirm this is not yet true" until that day.

## Error handling

- **Module absent or platform unsupported** (Android, iOS < 16.1, a build without the native module): every export is a silent no-op. Callers must NOT branch on `Platform.OS` at each site; the check belongs once, inside `liveActivity.ts`.
- **`start()` throws** (user disabled Live Activities in Settings, activity limit reached): swallow, log a breadcrumb, continue. Submitting an entry must never fail because a cosmetic surface could not start.
- **Token unavailable:** `currentPushToken()` returns null and registration is skipped. Part 2 treats a missing row as "do not push."
- **Already-running activity at start:** update it rather than starting a second. The one-activity rule is enforced here, not by callers.

## Testing

- `liveActivityState.ts` at 100% on all four metrics. Branches: `inFlightCount` of 0 / 1 / many, `endedCount` of 0 / 1 / many against a zero in-flight count, progress clamping below 0 and above 1, and `staleAt` derivation from the injected `now`. Assert the literal strings, not template reconstructions of them — a test that rebuilds the label from the same expression as the implementation would pass even if the copy were wrong.
- `liveActivity.ts` joins the `collectCoverageFrom` exclusion list beside `recording.ts` and `notifications.ts`. It is a thin wrapper over a native module and cannot execute in Jest. `LiveActivityBridge.tsx` needs no exclusion: `.tsx` is already outside `collectCoverageFrom`, which is only `src/**/*.ts`.
- No test asserts on the widget component. `.tsx` carries no coverage in this repo by design.

**Device verification is mandatory and cannot be skipped.** Nothing here is observable from typecheck or the suite:

1. Submit an entry, lock the phone, confirm the activity appears with neutral copy.
2. Submit a second while the first runs; confirm ONE row reading `Working on 2 entries`, not two rows.
3. Reopen the app after the pipeline finished; confirm the activity ends rather than lingering.
4. Leave an entry submitted and the app closed past the stale window; confirm iOS degrades the activity.
5. Confirm no stage name, entry title, or transcript text is ever visible on the lock screen.
6. Android: confirm submitting an entry is completely unaffected.

## Why `expo-widgets` is pinned exactly, unlike its siblings

`package.json` declares `"expo-widgets": "57.0.3"` with no tilde, while every other `expo-*` package uses a range. That inconsistency is deliberate and should not be "tidied up".

SDK 57 pins `@expo/ui: ~57.0.4` and `expo-widgets: ~57.0.3`. But each later `expo-widgets` requires a newer `@expo/ui` than the SDK allows:

| expo-widgets | requires @expo/ui |
|---|---|
| 57.0.3 | ~57.0.4 (matches the SDK baseline) |
| 57.0.4 | ~57.0.5 |
| 57.0.5 | ~57.0.6 |
| 57.0.7 | ~57.0.8 |

So a tilde range would let npm resolve to a version whose own dependency has drifted past the baseline, and npm would install a SECOND copy of `@expo/ui` nested under `expo-widgets`. `@expo/ui` ships `ios/` and `android/` and an `expo-module.config.json`, so that copy is a native module. Autolinking resolves `@expo/ui` only once, at the root, so the nested copy is inert dead weight rather than a live duplicate — but it is still carried into the build tree, and `npm ci` reproduces it faithfully from the lockfile.

Raising the root `@expo/ui` to match instead is not an option: that moves it off the SDK 57 baseline and the repo's own `scripts/check-dependency-bump.mjs` gate fails.

Revisit the pin only when the SDK's `@expo/ui` baseline moves, at which point the matching `expo-widgets` becomes installable again.

## Prerequisites

- **A new native build is mandatory.** `expo-widgets` is a native module, so there is no OTA path. Adding it moves the fingerprint and therefore the `runtimeVersion`, which means every already-shipped build stops being an OTA target until this one is live. Batch it with the other pending native-affecting work rather than cutting a build for this alone.
- `expo-widgets` is not available in Expo Go, which this project already does not support.
- iOS 16.1 minimum. The project targets 18.0, so no availability gating is needed.
- **The plugin creates a new Xcode extension target with its own bundle identifier, plus an App Group entitlement** (`group.<bundleId>` by default). Both must exist in the Apple Developer account before an EAS build can succeed: the widget extension's bundle identifier needs its own App ID, and the App Group identifier needs to be registered and enabled on both the main app's and the extension's App IDs. Provision these ahead of the first build; EAS does not create them for you.

## Out of scope

- Custom Dynamic Island compact and expanded layouts. Take the library default; a bespoke layout is real work for a surface visible for a few minutes.
- Push-to-start (`addPushToStartTokenListener`). The app is necessarily foregrounded at submit, so the app-wide start token buys nothing here.
- Home-screen widgets. `expo-widgets` supports them; a different feature deserving its own spec.
- Everything server-side: the `live_activities` table, the `live-activity-push` Edge Function, worker stage hooks, and the APNs credential. Part 2.

## Open question for Part 2

Where `registerToken()` sends the captured token. Part 1 defines the call site and the value; Part 2 defines the endpoint and storage. If Part 2 slips, `registerToken` can be a no-op without affecting anything in this spec.
