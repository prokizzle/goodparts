# Feature: Voice Journaling

## What

The user speaks; the app turns it into a journal entry and sends it off to be analyzed. This
is the only way entries are created — there is no typing path.

**Starting a take.** The home tab lists the prompts on offer, one card each with its own
Record action, and below them a full-width "Speak freely" pill, home's primary control
(GOO-977); a prompt's own screen offers
Record as well (see [Guided Prompts](feature-guided-prompts.md)). The user can speak against
any listed prompt, or speak freely. Either way one tap starts, and Stop on the recording
surface ends the take; while a take is in flight those start controls are disabled rather
than doubling as a stop. While the mic opens, the sheet and reflection modal ask the user to wait before
speaking. “Recording” and the timer appear only after the first retained audio buffer arrives;
cancelling startup never announces a live take. An insight can also be opened as a recording, which starts a take framed by that
observation (see [Insights](feature-insights.md)).

Cancelling microphone opening waits for native teardown before another take can start.

The initial microphone permission check is unknown until it settles: capture stays disabled,
but no denial prompt flashes. A failed check explains the problem and keeps the permission
action available for another attempt. The journal stays readable throughout (GOO-531).

**While recording.** A recording surface stays on screen for the whole take, so the user can
move between tabs, read an old entry, or look at a part, and still see how long they have
been speaking and stop from wherever they are. It can be collapsed to a slim bar, and it
never covers the tab bar. Expanded, it shows a short waveform of actual microphone
amplitude; silence and stale input settle to a flat line. Reduce Motion uses a quiet text
indicator instead. The user does not see their words during the take — the entry is
written up after they stop.

**Limits and interruptions.** A single take runs up to 30 minutes. About five minutes before
that limit the app says so, and at the limit it stops the take on its own — the entry is
still captured and saved rather than discarded. Normal recording is foreground-only: leaving
the app stops the take, and again the audio already captured is kept and turned into an entry.
On Android a dialog over the app (a share sheet, a permission prompt) does not count as
leaving unless it stays up for 10 seconds, and a take that does end this way is cut where the
app was left, so the time away is not part of the entry.
The Android Eyes-closed mode is the explicit screen-lock/display-off exception; audio-focus
loss still stops it.
An interruption during microphone startup also stops the take and its elapsed-time updates.

**Eyes-closed mode.** The opt-in setting changes a take to a screen-free mode for people who
want to put the phone down or turn the display off. Start and stop remain available through
the large recording affordance and haptic feedback; the recording surface hides the waveform
and keeps copy minimal. On Android, screen lock/display-off and brief AppState pauses do not
terminate an Eyes-closed take; audio-focus loss still stops it so phone-call-style interruptions
cannot record silence. iOS keeps the existing foreground-only lifecycle: interruptions or
leaving the app stop the take, while the saved audio remains recoverable. The mode still
records one whole file through the normal submit path: it does not stream, auto-submit on
silence, or add streaks or focus metrics.

**After stopping.** The entry appears in the feed immediately as a card that says it is
still being written up, and becomes the real entry when it is saved. If transcription
fails, the card says so and offers two actions: try again, which re-uses the same recording
rather than asking the user to speak it over, or discard, which drops the card and deletes
the audio. A take captured with no connection waits in that state and finishes when the
device is back online. A take awaiting current cloud consent says “Waiting for your OK to
transcribe” in the top bar and activity queue. Its Review cloud transcription action opens
the disclosure; accepting resumes saved audio without starting the mic, and declining keeps
it saved. Sign-in refusal explains how to finish waiting recordings first. Nothing about this survives only in memory — a take interrupted by
the app being killed is still there on relaunch.

**Kill switches (GOO-1019).** Two server switches can pause parts of this without a release
([decision 034](../../../../backend/context/decisions/034-server-side-kill-switches.md)). While `recording` is off, tapping record
says recording isn't available right now and no take starts; takes already recorded still
save. While `cloud_voice` is off, a cloud take is held, never failed: its card reads
“Transcription paused”, its audio stays on the phone, and it is transcribed once the switch is
back on. It never moves to the on-device engine. The app uses the last switches it read; with
none read yet, cloud voice counts as off and recording as on.

**Where the words are turned into text.** The user chooses this during onboarding and can
change it later in settings. The choice is presented in plain language and is the user's,
not a silent default (see [on-device transcription](../decisions/002-on-device-transcription.md)
and [cloud transcription](../decisions/003-cloud-transcription.md)).

The one-time 148 MB on-device model download starts only when Wi-Fi is reported.
A cached model works offline; connecting to Wi-Fi retries deferred preparation.
Completed download ranges survive interruptions and app restarts on both platforms; only
the unfinished range (up to 8 MiB) needs downloading again when the server honors ranges.
Onboarding names the download size and connection requirement.

When on-device model preparation fails, returning to the app or restoring connectivity tries
again automatically. A mic tap first shows the failure before retrying. A native initialization
failure preserves validated model bytes rather than forcing another large download.

Startup has one 15-second budget for authentication, pending account merges and loading the
journal. A stalled attempt shows the existing Retry state and preserves any visible entries.
Late responses from that attempt cannot clear the error or overwrite a newer attempt (GOO-529).

**The feed.** Entries are listed newest first under a day header, with a greeting that shows
the current streak and when the last entry was. The list can be filtered to everything, the
ones still being analyzed, the finished ones, or the failed ones, and pages in more entries
as the user scrolls. Under an active filter or with no connection, it stops auto-loading
rather than pulling page after page looking for matches.

**A single entry.** Opening an entry shows its title (or the date, when analysis has not
named it yet), the time, a status badge, and what the user actually said. Once analysis
finishes it also shows the mood and themes detected, a written reflection, the parts that
showed up with the lines that revealed them, and the people and places mentioned. If
analysis failed, the entry says so in the user's language and offers to run it again.

**Free use.** A user without a subscription gets five entries. The sixth attempt raises the
paywall before recording starts, not after they have spoken (see
[Subscription and Trial](feature-subscription-and-trial.md)).

## Why

The product's central bet is that a person mid-feeling will talk for four minutes and will
not type for four minutes. Removing the keyboard removes most of the reason journal entries
do not get written, so every decision in this feature is aimed at the gap between "I have a
feeling" and "it is recorded": one tap to start, no waiting for a transcript after stopping,
no lost take when the phone rings or the app is killed, and a paywall that interrupts before
someone speaks rather than after.

The corollary is that a recording the user has already made is treated as expensive. A
failed transcription is a retry, not a re-record. An interrupted take is saved, not
discarded. A background stop produces an entry.

## Acceptance Criteria

- Denying microphone access leaves the journal feed, prompts, filters, and existing entries
  readable. Only capture is disabled; its inline permission action can request access or open
  device Settings. Reflection recording errors offer the same recovery, and Settings always
  has a microphone row. Granting access enables capture without restarting the app.

- A user can record an entry from the home tab with a single tap, either free-form or
  against any listed prompt.
- With Eyes-closed mode enabled, Android takes survive screen lock/display-off and brief AppState
  pauses, while audio-focus loss still stops them; iOS retains its foreground-only lifecycle.
  Both use the existing whole-file submit path.
- Eyes-closed mode is opt-in, private by default, haptic/large-affordance stoppable, and adds
  no silence auto-submit, streaming transcript, streak, or focus-minute surface.
- The expanded recording sheet reflects actual microphone amplitude while recording,
  with a text alternative under Reduce Motion. The transcript appears after stopping.
- A live take remains visible and stoppable from every tab, and can be collapsed without
  being stopped.
- A take reaching 30 minutes stops on its own and still produces an entry; the user is
  warned roughly five minutes ahead.
- Sending the app to the background stops a normal take and still produces an entry. Android
  Eyes-closed screen-lock/display-off follows its documented exception; audio-focus loss still
  stops that take.
- Between stopping and the entry being saved, the feed shows a placeholder card for that
  take.
- A transcript returned to the client must contain at least five whitespace-separated words
  before submission. Short or empty results purge the local take and show “Nothing to work
  with yet” with a single OK control in both pending-take surfaces; no impossible Retry.
  Audio-first cloud uploads have no client transcript to check and remain unchanged.
- A failed transcription offers retry and discard; retry re-uses the same recording, and
  discard removes both the card and the audio.
- A take captured offline is preserved and completes when connectivity returns.
- While the `recording` kill switch is off, no new take starts and the user is told recording
  isn't available right now; takes already recorded still save.
- While the `cloud_voice` kill switch is off, a cloud take is held with its audio on the
  phone, shown as “Transcription paused”, and completes once the switch is back on. It is
  never failed and never sent to the on-device engine.
- On a Firebase Test Lab device (Play's pre-launch report), a cloud take is never sent. It is
  held the same way, paused with its audio on the phone and never failed, but the switch never
  releases it. On-device takes are unaffected (goodparts-p71g).
- Killing the app mid-flight does not lose a take that has already been recorded.
- Retrying a save never produces two journal entries for one recording.
- The user chooses where transcription happens during onboarding and can change it in
  settings.
- The feed lists entries newest first, can be filtered to processing, complete, or failed,
  and loads further pages on scroll when unfiltered and online.
- An entry screen shows what the user said even while analysis is still running.
- A failed entry can be re-analyzed from the entry screen.
- A free user is shown the paywall on their sixth entry attempt, before recording begins.

A queued part/person reflection whose subject was folded during a proven account merge stays
recoverable. An explicit ownership rejection durably clears the queued subject and explains
that Retry will finish saving without that link. The WAV, submission identity, owner and cloud
consent provenance are retained. Unknown failures never trigger this fallback (GOO-593).

## Related

- [Project Intent](project-intent.md)
- [On-device transcription](../decisions/002-on-device-transcription.md)
- [Cloud transcription](../decisions/003-cloud-transcription.md)
- [Recording surface](../decisions/013-recording-surface.md)
- [Submit idempotency](../decisions/009-submit-idempotency.md)
- [Durable transcription queue](../knowledge/patterns/durable-transcription-queue.md)
- [Idempotent RPC](../knowledge/patterns/idempotent-rpc.md)
- [Fail-safe destructive gating](../knowledge/patterns/fail-safe-destructive-gating.md)
- [Pipeline Visibility](feature-pipeline-visibility.md) — what happens to the entry next
- [Guided Prompts](feature-guided-prompts.md) — what the user is invited to speak about
- [Subscription and Trial](feature-subscription-and-trial.md) — the free-entry gate
- [Onboarding](feature-onboarding.md) — the transcription choice and mic permission
- [Privacy Controls](feature-privacy-controls.md)
- [Backend decision 034: Server-side kill switches](../../../../backend/context/decisions/034-server-side-kill-switches.md) — the
  `recording` and `cloud_voice` switches

## Status

- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active
- **Note**: Documented from existing implementation
