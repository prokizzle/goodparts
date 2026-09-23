# Home tab redo: insight first, prompts as a list

**Date:** 2026-09-23 · **Status:** Proposed · **Supersedes:** `docs/plans/2026-07-01-home-card-layout-design.md`

## Why

The app's strength is knowing what to ask and when. Today every prompt sits in one swipe pager
inside `RecordHeroCard`, so only the first prompt is ever really seen. The insight, which is the
proof that the app listened, sits below the record card as "Today's brief".

The 2026-07-01 decision merged the prompt into the record card when there was one prompt.
GOO-316 later turned that card into a multi-prompt pager. That change is why this design
replaces the 2026-07-01 layout.

## Decision

### Home layout, top to bottom

1. Top bar (unchanged) and greeting.
2. **Insight**: the top insight (`selectTopInsight`), shown larger and first. When there is no
   insight yet, this slot shows nothing and the list moves up.
3. **Prompt list**: one card per record-answerable prompt, in the same order the pager uses
   today (first-session lead, then server prompts by priority, then the daily prompt). This is
   a short list (usually 3 to 6), not an endless feed.
4. **Speak freely**: a record row with no prompt attached, always present.
5. **Recent**: the 3 newest feed rows (in-flight rows included) plus "See all", which opens
   `/history`.

The merge-candidate banner and the offline banner stay where they are relative to the list.

### Prompt card

- Prompt text as the headline.
- A **provenance line** under it that says where the prompt comes from, for example
  "The Critic · came up 4 times" or "From your recent entries".
- A **Record** button that starts a take against this prompt (same prompt id and subject as
  today).
- The existing `•••` "Stop asking this" menu, on server prompts only (decision of 2026-08-08).
- Tapping the card body opens `/prompt/[key]`.

### Prompt detail screen (`/prompt/[key]`)

It shows the prompt, the provenance line, a context section, and a Record button. How much
context it shows depends on what the prompt text already reveals:

| The prompt… | Context level | What is shown |
|---|---|---|
| names its part or person in the text | `profile` | Name, role, description or summary, recent quotes, link to `/part/[id]` or `/mention/[id]` |
| has a subject the text does not name (server `gap_fill`/`enrich`, the first-session entry prompt) | `quotes` | The user's own recent quotes about the subject. No part name, no IFS label, no system summary |
| has no subject (daily general prompt, category-gap prompt) | `none` | A short line of encouragement only |

The reason: `backend/worker/src/stages/suggest-prompts.ts` deliberately writes prompts that do
not name the part and do not ask the user to confirm what the system believes about it. Showing
the part profile beside such a prompt would undo that. When the text already names the part,
showing the profile costs nothing.

### History (`/history`)

The current feed (filter rail, day header, infinite scroll, empty and error states) moves
unchanged from the home tab to its own screen, with two exceptions. The home tab keeps its own
empty and error states for the Recent section, "Start fresh on this device" included: that
control appears only when there are no entries, and then home shows no "See all" to open
History. History's copy of the empty state offers no record action, because the microphone
prompt and the status of a take that fails to start both stay on the home tab.

### Recording from any screen

Retiring an answered server prompt moves out of `journal.tsx` and into `RecordingProvider`, so a
take started from the detail screen retires its prompt even after the user navigates away.

## Bug fixed along the way

`buildPromptOptions` receives only the daily prompt's text, so its `subject` is always `null`,
even when the daily prompt names a part ("What is the Critic trying to protect you from?").
A take answering it is not attached to the part. That breaks the acceptance criterion in
`context/intent/feature-guided-prompts.md`: "Recording against a prompt that names a part or a
person stores the resulting entry against that part or person". The detail screen also needs
this link to find the part.

## Out of scope (follow-ups)

- A worker-written provenance payload (why this prompt, why now). The v1 provenance line is
  derived on the client from the subject's name and frequency.
- Drag or expand animations on cards.
- Changes to the Insights, Parts or Mentions tabs.

## Delivery

Everything is in `src/` and `app/`, so no store build is needed and it ships over the air.
The daily-prompt subject fix ships first, on its own.
