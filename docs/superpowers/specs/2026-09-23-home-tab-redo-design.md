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
3. **Prompt list**: one card per record-answerable prompt, in the order the pager used (the
   first-session lead, then server prompts by priority, then the daily prompt). This is a
   short list (usually 3 to 6), not an endless feed.
4. **Speak freely**: a record row with no prompt attached, always present.
5. **Recent**: the 3 newest feed rows (in-flight rows included) plus "See all", which opens
   `/history`.

The merge-candidate banner and the offline banner stay where they are relative to the list.

### Prompt card

- Prompt text as the headline.
- A **provenance line** under it that says where the prompt comes from, for example
  "The Critic · came up 4 times" or "From your recent entries".
- A **Record** button that starts a take against this prompt (same prompt id and subject as
  today). It is disabled while any take is in flight: home never stops a take, the recording
  sheet does.
- The existing `•••` "Stop asking this" menu, on server prompts only (decision of 2026-08-08).
  Its trigger is named for its prompt, as Record is ("Options: <prompt>"), and it is disabled
  while a take is in flight, so the prompt a live take answers cannot be retired under it.
- Tapping the card body opens `/prompt/[key]`. The body (the headline and the provenance line)
  is one control, at least `HitTarget` tall. Record and the menu stay separate controls, each
  reached on its own by a screen reader.

### Prompt detail screen (`/prompt/[key]`)

It shows the prompt, the provenance line, a context section, and a Record button. How much
context it shows depends on what the prompt text already reveals:

| The prompt… | Context level | What is shown |
|---|---|---|
| names its part or person in the text | `profile` | Name, role (a part) or relationship (a person), description or summary, then the part's recent quotes or the notes on where the person came up, and a link to `/part/[id]` or `/mention/[id]` |
| has a subject the text does not name (server `gap_fill`/`enrich`, the first-session entry prompt) | `quotes` | A part: the user's own recent quotes about it, or the encouragement line while there are none. A person: the encouragement line only. The first-session entry prompt: the entry's title and the start of what was said. Never a name, an IFS label or a system summary |
| has no subject (daily general prompt, category-gap prompt) | `none` | A short line of encouragement only ("Say whatever comes. There's no wrong answer.") |

The reason: `backend/worker/src/stages/suggest-prompts.ts` deliberately writes prompts that do
not name the part and do not ask the user to confirm what the system believes about it. Showing
the part profile beside such a prompt would undo that. When the text already names the part,
showing the profile costs nothing.

Two cases follow from the same rule. A server prompt about a part is always `quotes`, even when
its text contains the part's name: the worker anchors a question in the part's felt quality,
which is where part names come from, so a match is coincidence rather than the prompt naming
the part. And a person the text does not name gets no quotes, because a person's appearances
hold the model's notes on how they came up, which can name them and read into them, not words
the user said.

Home and this screen read one app-wide set of options, so a card's key resolves here to the
question the card showed, including before the onboarding answers load, during the first data
load and across local midnight. The screen keeps that question while it stays open, even when
the day's pick moves.

- **A prompt no longer on offer when the screen opens** (answered or dismissed earlier, or
  replaced when the worker regenerated its prompts) shows "This question isn't open anymore",
  pointing back to the home tab.
- **A take for this prompt is this screen's own, whichever screen started it.** Record is
  disabled while any take is in flight, since the recording sheet owns stop. Once a take for a
  server prompt or the first-session entry prompt has really recorded and stopped, the screen
  says "This prompt has been answered" and offers no second Record. The day's pick stays open:
  home keeps offering it, so a take never closes it.
- **A tap that never starts a take** (the voice model still preparing, the paywall, a declined
  consent, a failed native start) never makes the screen say "answered" and leaves Record
  available. The status the flow raises for it shows under Record and is spoken to screen
  readers. A save that fails after the stop brings the question back with the error under
  Record.

### History (`/history`)

The current feed (filter rail, day header, infinite scroll, empty and error states) moves from
the home tab to its own screen. The home tab keeps its own empty and error states for the
Recent section, "Start fresh on this device" included: that control appears only when there are
no entries, and then home shows no "See all" to open History. History's copy of the empty state
offers no record action, because the microphone prompt and the status of a take that fails to
start both stay on the home tab.

History's own copy names only what History has:

- The day header over the unfiltered feed reads "All" (`formatDayHeaderTitle`), not "Recent",
  which is home's strip of the newest entries.
- The empty feed reads "Nothing here yet. Your entries will show up here." Its empty prompt wears
  the journal's book glyph in place of the microphone (`emptyPromptIcon`), since nothing on
  History records.
- A first take still on its way reads "Your first entry is on its way.", and one that failed
  reads "Your first entry needs you. Go back to the home tab to see it." Neither points at the
  panel up top, which History does not have.
- Offline, History shows `HISTORY_OFFLINE_MESSAGE` ("You're offline. Reconnect to load more
  entries."), because its infinite scroll pauses. Home, which never pages, shows
  `HOME_OFFLINE_MESSAGE` ("You're offline. Your journal will catch up when you reconnect.").

### Recording from any screen

Retiring an answered server prompt moves out of `journal.tsx` and into `RecordingProvider`, so a
take started from the detail screen retires its prompt even after the user navigates away. The
provider also names the prompt the take in flight answers, which is how the detail screen
treats a take started from home as its own.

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
