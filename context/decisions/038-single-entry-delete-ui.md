# 038 — Single-entry delete in the app, behind a copy-review flag

## Context

GOO-1040 lets a person delete one entry and checks that every artifact is gone. The server half
is backend decision 032 (`begin_entry_delete`, `cancel_entry_delete`, `delete_entry`,
`verify_entry_deleted`). The words make privacy promises, so App Compliance reviews them
(GRK-10), and nothing new may be visible until the owner signs off.

## Decision

- **Copy gate.** Every string is in `src/components/journal/deleteEntryCopy.ts`, behind
  `DELETE_ENTRY_COPY_REVIEWED`. While it is false the entry menu offers no delete action. It is
  true: approved by Nick, 2026-10-09 (owner session), with App Compliance's edits (GRK-13).
  The web's `ENTRY_DELETE_COPY_REVIEWED` in `apps/goodparts-web/src/lib/entry-delete-copy.ts`
  moves with it; the owner flipped both in one commit. The web's text and dates follow the OTA
  instead: its pages gate on `ENTRY_DELETE_COPY_LIVE` (reviewed, and `ENTRY_DELETE_GO_LIVE_DATE`
  set). The coordinator sets that date the day the OTA is verified, which shows the text and dates
  `ENTRY_DELETE_COPY_PUBLISHED` and the policy and help pages together. The entry menu's hint clause
  for the action (`menuHintActions`) is in the module too.
- **Order** (`src/services/entryDeleteFlow.ts`, every effect injected):
  1. Plan on the phone (`entryDeletePlan.ts`). Refuse while the entry is running (but not a take a
     collection withdrawal parked at `received` or `transcribing`: decision 032 step 1 says it is
     not in flight, so the screen offers the action once it reads the withdrawal, and begin's
     `entry_in_flight` still refuses one that is really running; nor an entry carrying a delete
     stamp once no withdrawal stands, see *Kept deletes are retried*), while any take
     this account owns is unsubmitted, or while the queue, WAV listing or merged-owner list
     can't be read. An unsubmitted take's refusal follows its card: still saving or offline says
     wait (or reconnect); failed or stranded says retry or discard from the journal's top panel;
     waiting for consent says choose there or discard.
  2. `begin_entry_delete`.
  3. Remove the recording under the owner's session, only when its key lies under this account's
     prefix. It counts as removed only when Storage lists the object among those it removed: an
     empty answer (absent, or filtered out by its policy) is not a removal, and `delete_entry`'s
     own storage re-read decides. If the remove throws, `cancel_entry_delete` runs and the entry is
     kept; the remove may still have landed, so the copy says the recording's removal couldn't be
     confirmed and the store reloads.
  4. `delete_entry`. On `kept` the entry stays stamped, so a retry is possible. On a refusal,
     `cancel_entry_delete` clears the stamp so Retry and re-admit are not left blocked. Storage does
     not roll back, so `kept` and `refused` carry `recordingRemoved` when step 3 removed it. A
     `delete_entry` that throws may have committed: the error is reported and verify decides. One
     that is missing (PGRST202, or 42883 from a function it calls) cannot have committed: the
     stamp is cleared and it is a refusal (`unknown_refusal`), still carrying `recordingRemoved`.
  5. `verify_entry_deleted`. A verify that throws or can't be read is `unknown`, never success.
     Residue gets one more scrub and a second verify. A `begin_entry_delete` refused as
     `entry_already_deleted` (an earlier attempt committed, its answer lost) is verified too, and a
     confirmed one goes on to step 6.
  6. Only after a confirmed delete: discard the takes stamped with this entry through
     `discardTranscription`, settle the takes held as `entry_deleting` for this entry (*Held takes*),
     drop the entry and the insights citing it from the store, and reload.
- **The stamp is never left silently.** Begin that throws (it may have committed), a refusal from
  `delete_entry` or a missing `delete_entry`, and an `unknown` result all send `cancel_entry_delete`, which is safe either way:
  it takes the account lock, so after a committed delete it answers `entry_not_found`, and before
  one the later delete answers `delete_not_begun`. `kept` keeps its stamp on purpose. Every RPC
  names the account the delete started for, so the flow checks the session before each step and
  stops after a switch. A cancel it cannot send then, or one that fails, is owed to that account
  (`entryDeleteOwedCancels.ts`, memory only) and sent on that account's next journal load. A new
  delete of the same entry takes it over only once `begin_entry_delete` answers `begun`: a plan
  or begin refusal stamps nothing, so the earlier stamp keeps its owed cancel.
- **Results** (`summarizeEntryDeletion`):
  - deleted: a confirmation, then the screen closes.
  - partial: lists what wasn't confirmed and never calls it gone. The provider sentence appears
    only when a provider copy is `requested_unconfirmed`. A cross-prefix recording is listed
    without that sentence.
  - kept: nothing was deleted, with the list of what blocked it. When the recording had already
    been removed it says so instead, and never "Nothing was deleted".
  - refusal: inline copy that names what clears it, led by the same recording sentence when the
    recording had already been removed. An unknown refusal code reads as "try again shortly".
  - The store drops the entry only on a confirmed delete; it reloads on deleted, unknown, not
    started, a kept or refused result whose recording went, a refusal from `delete_entry`
    (`stampCleared`), whose cancel may have changed the entry, and a begin refused as
    `entry_already_deleted` or `entry_not_found`, whose row is gone (`entryDeleteStoreEffect`).
    A flow that throws (begin's answer lost, after its cancel) reloads too, then rethrows.
- **What a cancel changes** (backend decision 032). Beyond clearing the stamp,
  `cancel_entry_delete` fails a parked transcription take with no recording key or no stored
  object as `audio_missing`, clears `audio_path` on a failed take the provider never saw whose
  object is gone, re-sends a `post_enrichment` the begun delete held back
  (`entries.post_enrichment_held_at`), and queues a resynthesis for an entry that fed summaries.
  The first is visible: after the reload the entry shows the existing `audio_missing` failure
  copy, which the refusal's "The entry was kept…" does not contradict. The rest happen on the
  server and change nothing the app shows at once. Begin's refusals are still `entry_not_found`,
  `entry_already_deleted` and `entry_in_flight` (an entry whose post-enrichment is still queued
  is in flight); `delete_entry` adds `delete_not_begun`, which reads as "try again shortly", as
  any unknown code does.
- **Missing RPC.** A PGRST202 or 42883 from `begin_entry_delete` arrives before any side effect.
  The flow then hides the action for the rest of the run (`entryDeleteAvailability.ts`) and
  records a Sentry warning. So does begin's "permission denied for function begin_entry_delete"
  (42501): PR 1 ships begin with no client grant, and its `authenticated` grant is this PR's own
  migration (`*_entry_delete_begin_grant.sql`), merged only once the PR 2 worker is verified
  (backend decision 032, rollout). A build that reaches a phone before that migration applies, or
  after a rollback revokes it, hides the action instead of failing every tap. Postgres refuses the
  call before the body runs, so there is no stamp to clear. Any other 42501 still surfaces.
- **The journal keeps showing an entry under a begun delete.** The app's reads (`loadEntries`,
  `loadMoreEntries`, the entry screen's reads, the realtime seed) do not filter
  `entries.deleting_at`, and its search filters what they loaded. A `kept` answer leaves the stamp
  on purpose so the delete can be retried, and an owed cancel is lost on a relaunch; a hidden
  stamped entry could then be neither reached, retried nor cancelled, since only a new delete
  (which re-stamps and clears) or a cancel clears the stamp. While it stands the server refuses a
  re-admit or Retry with `entry_deleting`, which the app treats as a designed refusal
  (`entryDeletingRefusal.ts`). That refusal does not name its entry, so a held take is linked to
  the deleted entry by the key it was refused on (*Held takes*); only a request without the
  entry's keys falls back to counting every held take in `localKept` without discarding it, so
  the summary lists "The recording saved on this phone" rather than report a recording gone. A delete under way on
  another device shows the entry until that device's delete is confirmed and this one reloads.
  The three moments it can meet now have their own words (*Stamp copy*, GRK-17).
- **Held takes.** A take the server refused as `entry_deleting` has no `submittedEntryId`, so the
  plan used to count every held take as possibly this entry's, and after a confirmed delete its
  card kept "Delete that entry again to finish", which could no longer be done. The link chosen is
  the server's own: `submit_entry` refuses on `entries.client_submit_key` equal to the take's
  client key (`storageObjectKey(job)`), and `submit_audio_entry` on `entries.audio_object_key`
  equal to its upload path (`<uploader uid>/<storageObjectKey>.wav`). Both columns are unique per
  account, so a take that matches was refused for this entry and no other
  (`entryDeleteTakeLink.ts`). The uploader is the take's owner or, for a take a proven merge
  re-owned after its upload, `mergedFrom`; any other prefix is not linked. The feed reads both
  columns (they predate the letter columns, so every fallback read has them), the entry carries
  them as `clientSubmitKey` and `audioObjectKey`, and the screen hands them to the delete when it
  is offered, so the link holds on the `entry_already_deleted` path too, after the row is gone.
  After a confirmed delete (verify answered `deleted`, either path) and while the session that
  asked is current, each linked take gets what Retry would give it
  (`settleTakeOfDeletedEntry`, sharing `removeDeletedEntryTake`'s core): its WAV and record go,
  and its card shows the existing entry-deleted line, or the "didn't finish" line, which is counted
  in `localKept`. Its upload was the entry's recording, which the delete removed. A take a Retry has
  queued, or a discard is removing, is left to that path and counted as kept. A held take that is
  not linked belongs to another entry: it keeps its line and is neither touched nor counted. Only
  a request with no keys at all (an entry with neither, such as a placeholder row) keeps the old
  rule (count every held take, touch none). No new
  copy. The alternative, re-driving submit for every held take after a confirmed delete, was not
  needed: it would re-transcribe or re-upload other entries' takes only to be refused again. The
  audio key carries the account's uid; it stays in memory and is never reported.
- **Kept deletes are retried.** The app reads `entries.deleting_at` for its own entries
  (`loadEntries`, `loadMoreEntries`; RLS scopes the rows) and carries it as `deletingAt`. While
  the database lacks the column the read steps down to the one without it, then to the one without
  the letter columns, and the entry carries no stamp: the old behaviour. A stamp freezes the
  entry's status, and begin stamps only an entry that is not in flight, so once no collection
  withdrawal stands a stamped entry is a retry of its kept delete whatever its status reads
  (`deletableWhileRunning` in `entryDeleteParked.ts`): after a reinstatement a parked take still
  reads `received`, yet nothing will run it (backend decision 032, *Parked takes*). The screen
  then offers **Delete entry** and the plan lets begin decide. While a withdrawal stands the
  parked rule decides, as before; a stamped later stage under one stays hidden. The screen asks
  for the withdrawal only for a parkable status or a stamped entry still reading as running, and
  until the answer lands treats the entry as processing. A `kept` result always reloads the
  journal, so the stamp is read without waiting for the next load.
- **Stamp copy (GRK-17).** Approved by Nick, 2026-10-09 (owner session); per App Compliance.
  `DELETE_ENTRY_STAMP_COPY` in `deleteEntryCopy.ts`, each behind `DELETE_ENTRY_COPY_REVIEWED`
  through a helper that answers null while unreviewed, so the surface keeps its old line:
  - `retryRefused`: Retry refused with `entry_deleting` (`retryOutcome`), on the entry screen and
    the activity card, still kept out of Sentry;
  - `takeHeld`: the pending-take card held as `entry_deleting` (`peekSurfaceState`), in place of
    the raw refusal. The card's error stays the refusal, which `isEntryDeletingCard` reads; only
    the line shown changes, and Retry and Discard stay;
  - `deleting`: "Deleting this entry…" under the entry's title while its delete runs, from this
    screen or the store's `entryDeletesInFlight`. It is announced once as the delete starts
    (`useAnnounceOnEnter`, not a live region, which is Android-only and speaks on mount), not
    when a screen opens on a delete already running.
  No help article quotes these moments, so the web is unchanged.
- **Launch sweep.** PR 2 defers every model job for an account while any of its entries carries a
  stamp, so a stamp the app leaves behind is no longer cheap. After a journal load lands for a
  session (a sign-in or an account switch; a foreground reload of the same session does not count),
  and while no delete runs on this phone for the account, `entryDeleteSweep.ts` (wired in
  `entryDeleteSweepRuntime.ts`, started from `loadAll`):
  1. sends the cancels owed to the account, including those a previous launch persisted;
  2. reads every stamped entry of the account from the server (`loadStampedEntries`, not only the
     feed's pages), and takes those whose stamp is older than the grace, oldest first, one at a
     time;
  3. honours the user's intent first: the full delete runs again once, through the store's
     `deleteEntry` as a retry of a stamped entry (storage removal, `delete_entry`, verify, and the
     held-take settle on a confirmed delete);
  4. only if that answered `kept`, was refused by the server with the stamp still standing, or
     threw, it cancels the stamp, so the entry shows normally with Delete offered. A flow that
     already cleared or owes the stamp (`not_started`, `unknown`, a refusal with `stampCleared`)
     gets no second cancel, and missing RPCs stop the sweep. A refusal from this phone's own plan
     (`isPlanRefusal`) sent nothing and can be timing alone: at launch the pending-take cards may
     arrive after the journal, so a take held as `entry_deleting` reads as owed. That entry is
     deferred, not cancelled: its stamp stands, and the session is freed so a later load sweeps
     again.
  An entry a delete on this phone is running is skipped, and the sweep stops once the session is no
  longer current; a cancel it cannot send then is owed, durably, to that account. It runs once per
  session and never twice at once for an account. No prompt and no copy: results reach the user
  through the journal reloads the store already does, and telemetry is Sentry breadcrumbs (an
  outcome and the entry id). A sweep re-run is itself a delete in flight, so a tap on Delete joins
  it rather than starting a second.
  - **Grace and clock.** `ENTRY_DELETE_SWEEP_GRACE_MS` is 10 minutes, the time left to the delete
    that set a stamp. `deleting_at` is the server's clock and no cheap server "now" exists (no RPC
    returns one, and the session token's times are a loose bound), so the device clock compares,
    with `ENTRY_DELETE_SWEEP_SKEW_ALLOWANCE_MS` (5 minutes) on top: a stamp is due only when the
    device reads it as at least 15 minutes old. A slow device clock only sweeps later, and a stamp
    that reads as in the future waits. A clock more than 5 minutes fast can take a stamp younger
    than 10 minutes; this phone's own live deletes are skipped regardless, so that only matters for
    another phone's live delete, the race below.
  - **Owed cancels persist.** `entryDeleteOwedCancels.ts` writes every change to AsyncStorage
    (`goodparts.entryDeleteOwedCancels.v1`, a list per account; entry ids only), the store the
    queue's merged-owner list and other device state use, and the first flush of a launch reads it
    back. Changes made before that read (an owe, a forget, a merge's re-own) are replayed onto the
    stored list once it is read, so a cancel forgotten meanwhile stays forgotten and a re-own moves
    the stored cancels too. Nothing is written until the store has been read, and nothing after a
    read that failed, since a write from memory alone would drop what the unread store holds; that
    process then keeps them in memory, as before. A delete waiting on a cancel starts that read
    itself and waits for it, and a flush that resumes to find the delete in flight leaves the
    cancel owed for its begin to take over.
  - **A cancel refused after a switch.** A cancel names the account it is owed to. Sent after the
    session switched (between the flow's session check and its call, or partway through a flush),
    the server refuses it as `session_mismatch`. That is the expected answer, not a fault: the
    cancel is owed again, durably, to its own account, and no Sentry report is sent. Every other
    failed cancel is still reported.
  - **The backstop.** A user who never reopens the app is bounded by the backend's 24-hour backstop
    (a separate migration that ships before this PR's begin grant), not by this sweep.
- **Telemetry.** Sentry gets `flow: 'entryDelete'`, the entry id and a reason. It never gets
  content or the storage key, which carries the uid (GOO-1016). No PostHog event is added.
- **Admission.** `entry_deleted` now proves that no entry row exists, so it is in
  `PRE_INSERT_SERVER_REJECTIONS`. A take refused with it discards its upload.
- **No native change.** Only `src/` and `app/` change, and the fingerprint is unchanged.

## Known gaps

- **Two phones deleting one entry (accepted v1 risk).** A stamp does not record which call set it.
  If another phone is mid-delete when this one reloads, this phone offers Delete for the stamped
  entry too, including a take that reads as running (*Kept deletes are retried*); begin is
  idempotent, so both deletes run. If either then ends without a delete it knows committed, its
  `cancel_entry_delete` clears the stamp the other relies on. The same race already stood for a
  stamped settled entry. Follow-up GOO-1050: stamp ownership, so cancel and delete act only on a
  stamp that call set. The launch sweep can do the same once a stamp is past its grace: its cancel
  can clear a stamp another phone's delete still relies on, but only after 10 minutes (sooner only
  on a device clock more than 5 minutes fast).
- Reflections on other entries may paraphrase the deleted one, and nothing records which ones did
  (owner decision Q1). The web copy says so.
- The flag that hides the action after a missing RPC lives in process memory, so a relaunch
  tries again. The copy says so: close and reopen the app later.
- Owed cancels persist across a relaunch (*Launch sweep*), except in a process whose read of the
  stored list failed, which keeps them in memory only. The next launch's sweep still finds the
  stamp itself and resolves it.
- The account-deletion receipt (`deleteAccountCopy.ts`, `partialMessage`) does not carry the
  provider sentence. It is out of scope here on purpose: `delete_account` reports only the count of
  `deletion_register` rows outstanding before the delete, never a per-provider status, so it cannot
  tell when a provider copy is `requested_unconfirmed`; the sentence names "this recording", one
  entry's; and its "nothing you wrote remains" is reviewed copy outside GRK-10. The operator's
  delete and access replies carry the sentence (GOO-654-LAUNCH.md). Bringing the account receipt
  in line needs a provider status from `delete_account` first: a follow-up, not this change.

## Related

- backend `context/decisions/032-single-entry-delete.md`
- [008-ota-runtime-version](008-ota-runtime-version.md)
