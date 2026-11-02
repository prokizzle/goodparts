# Feature: Onboarding

## What

First launch holds a short animated splash — long enough that the moment is seen —
then routes either into onboarding or straight to the journal, depending on
whether onboarding has been completed before. Completion is remembered on the
device, so the flow runs once.

The flow is a sequence of full-screen steps with a progress indicator and a back
control. A skip control appears once both consent cards are answered (GOO-1102).

1. **Welcome.** "You are many parts." A one-line statement of what the app is: a
   quiet place to listen to them, spoken freely, on the user's terms.
2. **Cloud storage and analysis.** The signed collection disclosure's title and
   summary, with the full text one tap away, and two equal answers, Allow and Not
   now, neither chosen in advance. Allow records the consent; Not now records nothing,
   unless a fresh read finds a grant already in force, which the card then shows as held.
3. **Usage analytics.** Asked on its own card, never bundled with the one before:
   the signed analytics text in full and the same two equal answers. Not now revokes any
   grant that may be in force, and records nothing when none can be.
4. **What IFS is.** "There are no bad parts." A plain-language introduction to the
   model the whole app rests on — managers keep you organised, exiles hold old
   pain, firefighters react fast to protect you, and Self can lead them all.
5. **How it works.** Four beats: record (a minute or half an hour), transcribe (our transcription account is
   opted out of model training, and we never use it to train AI), reflect (the app gently names the parts it hears),
   return (revisit them and get to know them over time).
6. **Permissions.** Microphone is requested and marked required. Notifications
   (for gentle reminders) and biometric lock (to keep entries private) are
   requested and marked optional. Each row can be granted individually and shows
   a confirmation once granted. Declining an optional one does not block
   continuing, and the screen states that all of these can be changed later.
7. **Who shows up for you most often.** A short list of recognisable archetypes —
   inner critic, perfectionist, people-pleaser, withdrawer — plus "someone else".
   The screen says the choice can be renamed later.
8. **What brought you here.** Stress and overwhelm, relationships, understanding
   myself, or habits and patterns. The screen states plainly that this tunes the
   very first prompts and that anything can be explored later.
9. **Your first reflection.** Three starter question cards: one from the set for
   the archetype picked in step 7, one from the set for the focus picked in step 8
   and one general question, each among the gentlest four of its set (GOO-1115). The
   first is today's question, the one Home shows that day. A short explanation says to
   answer in their own words and what happens after they stop. The primary action
   opens today's prompt screen, where Record starts the take; “Explore the journal
   first” opens Home without recording.

**The two answers are prompt seeds, nothing more.** They shape the first prompts
the home tab offers so a brand-new account does not open on generic copy. The
archetype picked in step 7 never becomes a real part in the catalogue, and the
seed stops being used as soon as real parts, real mentions, or real generated
prompts exist. Once the answers are saved, onboarding also starts the backend prompt seed
on that launch. This network work never delays completion; the existing seed gate handles
account ownership, returning users and already-seeded answers.

**The first recording is invited, not required.** The last screen shows today's
question first, followed by a focus question and a general one, from the approved
seed pool (see [Guided prompts](./feature-guided-prompts.md)). Different answers give
different cards on every day. The three cards are a radio group (GOO-1109): today's question is
selected by default, a tap selects another, and the selected card shows a check
mark and an accent border. **Start with this question** completes onboarding,
persists the answers with the chosen question's generated-prompt id (never its
text) and opens the real prompt screen on that question; the user still chooses
when to tap Record. Home keeps the chosen question as the daily prompt until the
first take, then the daily pick rotates as before. Exploring first also completes onboarding to Home. Recording,
transcription and analysis are never a condition for app access.

**Past writing can be brought in from the last screen.** On the Supabase backend it also
offers **Bring in past writing**, which opens the import of another journal's export (see
[Bringing In Past Writing](feature-journal-import.md)). It needs no microphone and is never a
condition for finishing onboarding.

**Whatever recording needs is prepared in the background.** If the chosen way of
turning speech into text requires a one-time preparation, it starts as soon as
onboarding opens and runs while the user reads. Finishing onboarding never waits
on it. If that preparation fails, the failure is surfaced later at the record
control — which can retry — and never as an onboarding step the user cannot get
past.

**Skipping is real, after consent.** Skip finishes onboarding at any step after the
two consent cards, persisting whatever answers were given so far, and lands the user
on the journal. Welcome and the cards have no Skip, so no route passes them by.

**Where people stop is measured, with consent.** Each step viewed, completed or
skipped, each permission answer and each time the app is left mid-onboarding is a
PostHog event naming only the step (decision 039), sent only after the analytics
card is answered Allow.

## Why

The app asks for two unusual things in the first thirty seconds: permission to
listen, and a willingness to think about oneself as plural. Neither survives being
sprung on someone. The IFS step exists because "parts" is the vocabulary every
other screen uses, and a user who has not met the idea will read the parts
catalogue as the app telling them what is wrong with them rather than as a map of
protectors doing their jobs.

Permissions are asked for with their reasons attached, and only the microphone is
required, because a first-run flow that demands notifications and biometrics
before showing anything reads as extraction. Being explicit that everything is
changeable later lowers the cost of saying yes and of saying no.

The two personalisation questions are worth a step each because the alternative —
a brand-new user meeting a generic prompt — is the weakest possible first
impression of a product whose entire value proposition is that it remembers you.
They are cheap to answer and they retire themselves, so they cost nothing later.

The final bridge makes the next action visible before the user reaches Home: they
see their first question, know what to do with it and know what follows a take.
Keeping “Explore the journal first” avoids turning a private, spoken reflection
into an onboarding hurdle.

Making background preparation non-blocking is the outcome of a real failure: an
earlier version held the final step until preparation reached a ready state, which
trapped users behind a failed download with no way forward and no way back. The
rule now is that onboarding always terminates, and anything that can fail is
retried at the point of use.

## Acceptance Criteria

- The splash is shown for a visible minimum on launch, and the app routes onward
  only once both the destination is known and that minimum has elapsed.
- A user who has completed onboarding is routed to the journal and never sees the
  flow again.
- If the completion check cannot be resolved, the user is routed into onboarding
  rather than left on the splash.
- Every step after Welcome shows progress; back is reachable from every step after
  Welcome, and skip from every step after the two consent cards.
- The final step lists three starter questions, archetype, focus and general, with
  the daily question Home shows that local day first. None names the archetype.
- Its primary action completes onboarding and opens the prompt screen; its secondary
  action completes onboarding to Home without starting a take.
- Onboarding completion and app access do not depend on starting, transcribing or
  analysing a recording.
- The two consent cards come right after Welcome, each with Allow and Not now in
  one style and neither preselected; the cloud card stays with a Retry when its
  grant cannot be stored.
- The microphone is presented as required; notifications and biometric lock are
  presented as optional and can be declined without blocking progress.
- Each permission can be granted individually and shows a granted state once
  allowed.
- The permissions step and the cloud card both state that the choice is changeable
  later in settings.
- Skipping at any step after the consent cards completes onboarding, persists the
  answers given so far, and lands on the journal.
- Completing or skipping onboarding never waits on any background preparation.
- A failure in background preparation does not block, interrupt, or reverse
  onboarding; it is surfaced later at the record control with a way to retry.
- A failure to save the onboarding answers does not prevent onboarding from being
  marked complete.
- The archetype chosen during onboarding influences the first prompts and does not
  appear in the parts catalogue.
- Both onboarding answers stop influencing prompts once real parts, mentions, or
  generated prompts exist.
- Saving the answers triggers the backend prompt seed on the same launch without waiting
  for the network before completing onboarding.
- Corrupt or unrecognisable stored onboarding answers are treated as absent rather
  than causing an error on the journal.

## Related

- [Project intent](./project-intent.md)
- [Voice journaling](./feature-voice-journaling.md) — what onboarding prepares for
- [IFS parts](./feature-ifs-parts.md) — the vocabulary introduced in step 4
- [Guided prompts](./feature-guided-prompts.md) — consumes the two onboarding answers
- [Privacy controls](./feature-privacy-controls.md) — the lock and transcription choices offered here
- [Bringing in past writing](./feature-journal-import.md) — offered from the last step
- [Reminders](./feature-reminders.md) — the optional notification permission asked for here
- [Subscription and trial](./feature-subscription-and-trial.md) — what happens after the free entries run out
- [ADR 002: On-device transcription](../decisions/002-on-device-transcription.md) — the preparation warmed in the background
- [ADR 003: Cloud transcription](../decisions/003-cloud-transcription.md) — the alternative offered at the choice step
- [ADR 006: expo-router navigation](../decisions/006-navigation-expo-router.md) — the splash and onboarding routes
- [ADR 012: Design system](../decisions/012-design-system.md) — the typography and palette these screens use
- [ADR 013: Recording surface](../decisions/013-recording-surface.md) — where a failed preparation is retried
- [Pattern: covered pure helper](../knowledge/patterns/covered-pure-helper.md) — step navigation and copy live in tested pure code
- [Pattern: theme via useTheme](../knowledge/patterns/theme-via-usetheme.md) — how these screens stay correct in dark mode

## Status

- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active
- **Note**: Documented from existing implementation
