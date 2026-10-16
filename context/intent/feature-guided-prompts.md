# Feature: Guided Prompts

## What

The home tab never shows a blank invitation. It lists gentle questions, one card
each, and every card carries its own Record action.

**Where prompts come from.** Two sources, in priority order:

1. **Prompts the app generates for you after analysing your entries.** Once an
   entry has been processed, the backend proposes follow-up questions tied to
   what it heard — a part it wants to know more about, a person who keeps coming
   up, a gap it noticed. These carry a priority and the highest-priority one is
   shown first, except in the first-session case below, which is promoted ahead of
   them.
2. **A daily reflective prompt built on-device from your own parts and the people
   you have mentioned** ("What is *the Inner Critic* trying to protect you from?",
   "What's alive in your relationship with *Sam* right now?"). This rotates at local
   midnight and stays the same within the day, so the daily question does not change
   each time you open the app, nor when a recording reorders your parts and people.
   The one thing that moves it within the day is answering it: once a take on a part
   or person stops, that part or person is not the daily question again until the
   next day, and the card moves to another of them or to a general question. (Known
   limit: the question is drawn from your 20 most frequent parts and 20 most frequent
   people, so a recording that pushes the day's subject out of its top 20 also moves
   the card, though never to someone already answered that day.) It is always present
   as the last option, so there is never a state with nothing to answer.

**The first one back.** Once a user's very first recording has been analysed, the
list leads with a prompt that names something found in that entry — a part, or a
person — ahead of everything else, because priority ranks prompts against each
other and knows nothing about it being someone's first day. If that entry turned
up no parts and no people, the list still leads with a question about the entry
itself, quoting its own subject or the user's own words; the generic daily
question is not good enough on the one occasion the app most needs to sound like
it listened. Prompts about an entry arrive shortly after the analysis finishes
rather than with it, so until one does the list looks exactly as it always does —
nothing is held open waiting for it. Recording a second entry ends this for good.

**One card per prompt.** Every prompt on offer is its own card, in the order above,
so none is hidden behind another. A card says where its prompt comes from, and its
Record action records against that prompt. Tapping the card's body — its question
and the line saying where it comes from — opens the prompt on its own screen, the
same question the card showed, with only as much context as its text already
reveals: the part's or person's profile when the prompt names them; the user's own
words about a part it does not name; the first entry's title and opening words for
the question about that entry; and only a short line of encouragement for a person
it does not name, or for a prompt about no one in particular. What the app has noted
about a person is its own reading of them, not their words, so a question that does
not name them shows none of it.

**Only answerable prompts appear here.** Prompts the app raises that are *not*
answered by speaking — "are these two parts the same?", "would you like to rename
this part?" — never reach the prompt list. They are acted on where they belong,
in the parts and mentions surfaces, as a banner with the actual choice attached.
The prompt list is reserved for prompts a recording answers.

**Answering.** Recording from a generated prompt's card, or from its own screen,
records against that prompt: the entry is attributed to it, the prompt is marked
answered so it stops being offered, and its card leaves the list when the take stops
rather than repeating the question just answered. A prompt is only consumed when a
recording genuinely started and stopped — a recording that failed to start leaves
the prompt in the pool. The prompt's own screen follows the take wherever it was
started: once it has stopped, the screen says the prompt was answered and offers no
second Record. A prompt that is no longer on offer — answered elsewhere, dismissed,
or replaced by newer prompts — opens as "This question isn't open anymore", with
the way back to the home tab. While a take is running, "Stop asking this" is not
available, so the question being answered cannot be withdrawn under it.

**Speaking freely instead.** Below the prompt cards, a full-width "Speak freely" pill,
home's primary control, starts an unattributed entry (GOO-977). A prompt is a suggestion,
never a gate. Under it, one quiet "More ways to begin" row opens a sheet with the ways to
begin that are not a recording: finding some calm first, asking your journal, and writing an
unsent letter. Each sheet row shows its icon, its title and what it opens; an option the
backend cannot serve is left out, and with none the row is hidden.

**Before you have any history.** A brand-new user has no parts, no mentions, and no
generated prompts. Two answers captured during onboarding — the part that shows up
most often for you, and what brought you here — seed the first prompts so the very
first question already sounds like it is about you. The seed retires by itself the
moment real parts, real mentions, or real generated prompts exist. The onboarding
answer never becomes a real part in your catalogue.

The seed questions come from a fixed pool Nick approved word for word (GOO-1115): eight
for each archetype (Someone else included), eight for each focus, and ten general ones. Once a part or person is named, the
daily pick draws from them and the first four general questions only, so a user's own
parts and people keep their share of the days.
They ask what a pattern does in the user's day, in the present tense. None names the
archetype, because that would name a part the app has not found; none asks what a
pattern fears or where it came from. Each question keeps an id made of its set and its
place in the set, and new questions are only ever appended, so an id saved on the
device always names the same question. The ids saved before this pool (`seed:part`,
`seed:focus:<i>`) still open a question from the new sets.

The last onboarding screen lists three starter questions for the current local day:
one from the archetype set, one from the focus set (a general one when there is no
focus) and one general one, each from the first four of its set, the gentlest. They
are the same all day and change by day. The first is the daily question Home shows
that day. The general question "Which of your reactions this week felt bigger than
the moment?" is never on that screen. Its primary action opens the actual screen for
the chosen question, while exploring first lands on Home and leaves prompts available.

After the first day, until a part or person is named, the daily question takes the
sets in turn by day (archetype, focus, general) and shows a question from that set
not shown before. The questions shown are remembered on the device, by id only, and a
set starts over once all of it has been shown. A starter question chosen in
onboarding still holds the daily slot until the first take.

**Freshness.** Generated prompts arrive after processing finishes rather than with
it, so the list updates on its own while the app is open — a new prompt appears
without needing a relaunch or a pull-to-refresh.

**Quote-back follow-ups.** After at least three settled appearances across two weeks, the
worker may invite the user to revisit a subject with an exact line from an earlier entry.
The quote must match the original transcript, come from an entry at least two weeks old, and
link back to that entry. A follow-up waits two weeks before another can be offered; choosing
“Stop asking this” retires quote-backs for that subject. Letters, imported entries, and
crisis-adjacent writing never supply a quote.
On the card and the prompt screen, a quote-back names its source once: the line under the
quote says "From an earlier entry" (or "About <name>" when the prompt names its person), and
the one action is **Open entry**, shown only when the source can be opened (GOO-988).

**Home-screen question widget (iOS).** On unless the user turned it off (GOO-1118), the iPhone
Home Screen widget shows the same stable daily question as Home. Tapping the small widget, or the
mic on the medium one, opens its prompt screen directly into recording; tapping the question on the
medium widget opens it to read. The widget receives only that question and its opaque prompt key.
App lock or unavailable prompt data produces a generic placeholder with no launch target; when the
widget is turned off, it says so and links only to its setting (decision 034).

## Why

The hardest moment in a journalling app is the empty screen. "Record something"
asks the user to do the work of choosing a subject before they have done any of
the work of reflecting. A specific, gentle question removes that step.

Prompts drawn from the user's own parts and people do something a generic prompt
library cannot: they make the app feel like it remembered. Returning after a few
days to "When did *the Perfectionist* show up recently — and what set it off?"
signals continuity, which is the whole point of a longitudinal journal.

Retiring answered prompts matters as much as generating them. A prompt that keeps
reappearing after you answered it reads as the app not listening — precisely the
opposite of the feeling this product is built to produce.

The escape hatch is not a concession. Some sessions arrive with their own subject,
and a prompt that cannot be ignored is a prompt that makes the app feel like
homework.

## Acceptance Criteria

- The home tab lists every record-answerable prompt as its own card, in priority order,
  after the first-session lead and before the daily prompt.
- There is always at least one prompt card on the home tab, whatever the account's age or history.
- Each card shows where it comes from, a Record action, and (server prompts only) "Stop asking this".
  Tapping the card's body (its question and where it comes from) opens that prompt's own screen.
- A prompt's own screen shows the part or person profile only when the prompt's text names it.
  Otherwise it never shows the subject's name, role, description or summary: a part it does not
  name shows the user's own quotes, and a person it does not name shows only a line of
  encouragement.
- A prompt's own screen says it was answered only after a take for it really recorded and
  stopped, whichever screen started the take, and then offers no second Record. A prompt no
  longer on offer opens as "This question isn't open anymore", never as a blank screen.
- With "Read prompts aloud" on (off by default), a prompt's own screen offers Listen above Record.
  Tapping it reads the question in the phone's own voice and, when the reading ends, starts the
  take exactly as Record does. Nothing is read aloud without that tap, and leaving the app stops
  it (decision 028).
- An answered prompt leaves the list when its take stops, whichever screen started it.
- Recording without a prompt is always one tap from the home tab.
- Generated prompts are ordered by priority, highest first, ahead of the daily
  reflective fallback. One exception, below: a first-session prompt is promoted to
  the front regardless of its priority, because the moment it answers is gone by
  the second entry.
- A user with exactly one entry, once it has been analysed, is shown a prompt about
  something found in that entry first — and a prompt about the entry itself when it
  yielded no parts or people. With nothing yet to say about it, the list is
  unchanged: no placeholder and no reserved space.
- Recording against a prompt that names a part or a person stores the resulting
  entry against that part or person, not only against the prompt.
- Recording against a generated prompt attributes the resulting entry to that
  prompt and marks it answered.
- A recording that never actually starts does not consume the prompt on screen.
- Prompts that ask the user to merge or rename something never appear in the
  home tab's prompt list; they are surfaced on the parts or mentions surface with
  their action attached.
- While a generated prompt is showing, a visible option to record a free entry
  instead is available, and using it produces an entry attributed to no prompt.
- The daily reflective prompt is drawn from the user's own parts and mentioned
  people where any exist, and does not change within a local calendar day unless
  its part or person is answered. A part or person answered that day, or with a take
  on it still pending, is not the daily prompt again until the next local day. When
  every one of them has been answered, the daily prompt is a general question, never
  the onboarding seed.
- A user with no parts and no mentions still sees a prompt shaped by their
  onboarding answers; that seeded prompt disappears once real material exists.
- No seed question names the onboarding archetype.
- Onboarding's three starter questions differ for different answers on every day,
  and the first is Home's daily question on the first day unless another was chosen.
- Before a part or person is named, the daily question does not repeat a question
  from its set until the whole set has been shown.
- A first question saved by an earlier version still opens a question.
- The onboarding answer used to seed prompts never appears in the parts catalogue.
- Newly generated prompts become available while the app is open, without a
  relaunch.
- A subject with three or more distinct appearances across at least two weeks may receive a
  quote-back prompt using a transcript-verified line from an entry at least two weeks old;
  the quote links to its source entry, and dismissed quote-backs are not regenerated.

**What is new.** A server prompt that arrived since Home was last seen wears a
small "New" chip, and its card's accessible name starts with "New.". Prompts are
compared by what they ask rather than by id, because the open set is rewritten
after every entry and a re-inserted question is not a new one. The chip marks a
card and never moves it ([decision 033](../decisions/033-home-entry-completion-summary.md)).

## Related

- [Project intent](./project-intent.md)
- [Voice journaling](./feature-voice-journaling.md) — the recording this prompt starts
- [IFS parts](./feature-ifs-parts.md) — one source of prompt subjects
- [People and mentions](./feature-people-and-mentions.md) — the other source
- [Insights](./feature-insights.md) — the other thing analysis produces
- [Onboarding](./feature-onboarding.md) — captures the two prompt seeds
- [Pipeline visibility](./feature-pipeline-visibility.md) — prompts appear after processing
- [ADR 004: Supabase over Firebase](../decisions/004-backend-supabase-over-firebase.md) — where generated prompts live and how they arrive live
- [ADR 005: Zustand for state](../decisions/005-state-management-zustand.md) — how the prompt pool is held client-side
- [ADR 013: Recording surface](../decisions/013-recording-surface.md) — where a prompt's take runs
- [ADR 033: Home entry completion summary](../decisions/033-home-entry-completion-summary.md) — the "New" chip and how prompt novelty is judged
- [Pattern: covered pure helper](../knowledge/patterns/covered-pure-helper.md) — prompt selection and filtering live in tested pure code

## Status

- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active
- **Note**: Documented from existing implementation
