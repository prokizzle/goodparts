# GOO-317 — Record from an insight (shared recording provider + modal)

## Problem
Insights are a dead end. GOO-317: tapping an insight should open a recording flow
pre-contextualized with the insight, and return to the insight on save/cancel.

## Constraint
`useRecordingFlow` registers the background-transcription callbacks **once at
module level** (`configureTranscription` in a `useEffect`). A second instance
would clobber the first's wiring, and mic capture is a singleton. So there must
be exactly ONE `useRecordingFlow` in the tree, reachable from both the journal
card and an insight-launched modal.

## Architecture — a shared RecordingProvider

### `src/components/recording/RecordingProvider.tsx` (mounted in `(tabs)/_layout`)
Owns the single recording instance and the app-level record surfaces:
- one `useRecordingFlow` (saveEntry + pending wiring),
- `saveEntry` with the trial-exhausted → paywall backstop,
- the **paywall** `Modal` (moved out of `journal.tsx`),
- the **insight-record** `Modal`,
- trial-gate + start-guard shared by every entry point.

Exposes via context (`useRecording()`):
- recording state: `recording`, `duration`, `partialTranscript`, `error`, `hint`,
- `beginRecord(promptId, { onStart })` — gate + start-guard + `handleMic` (the
  journal-only free-vs-prompted card state stays in `journal.tsx`, not the API),
- `openInsightRecord(insight)` — open the modal contextualized by an insight.

### `journal.tsx`
Consumes `useRecording()` instead of owning `useRecordingFlow`. Its journal-card
prompt logic stays local (cardPrompt, GOO-318 retire, GOO-322 free-vs-prompted
display) and reads the shared recording state. The paywall `Modal` moves to the
provider.

### `src/components/recording/RecordModal.tsx`
A full-screen `Modal` reusing `RecordHeroRecording` + the record orb, showing the
insight text as context. Idle → a "Reflect on this" start button; recording →
the live view; stop enqueues the take (background transcription, same as the card).
Dismiss (save handoff or cancel) closes → back to the insight. The take is saved
free-form (`promptId: null`) — an insight isn't a server prompt.

### Insights tab
Insight cards become `TouchableOpacity` → `openInsightRecord(insight)`; dismissing
the modal returns to the (unchanged) insights list — "the insight they came from".

## Increments (verify tsc + tests each step)
1. Extract `RecordingProvider` + `useRecording`; move the paywall Modal; make
   `journal.tsx` consume it. Journal recording must behave exactly as before.
2. Add `RecordModal` + `openInsightRecord`; render it in the provider.
3. Make insight cards tappable.

## Coverage
Provider / hook / modal are native-facing `.tsx`/`.ts` (not coverage-gated, like
`useRecordingFlow`). Any pure helper extracted gets its own tests. `journal.tsx`
behavior is unchanged; existing suites stay green.

## Acceptance mapping
- Tap insight → record pre-contextualized ✓ (`openInsightRecord`)
- Save from insight flow → return to insight ✓ (modal dismisses to insights)
- Cancel → return to insight ✓ (modal close)
