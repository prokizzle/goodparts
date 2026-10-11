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
     feed's pages), and takes those whose stamp and latest begin are both older than the grace
     (*Grace from the latest begin*), oldest first, one at a time, each at most once, reading the
     list again before each;
  3. honours the user's intent first: the full delete runs again once, through the store's
     `deleteEntry` as a retry of a stamped entry (storage removal, `delete_entry`, verify, and the
     held-take settle on a confirmed delete);
  4. only if that answered `kept` or was refused by the server with the stamp still standing, it
     cancels the stamp, so the entry shows normally with Delete offered: a `kept` re-run under its
     own stamp token, a refused begin, which owns nothing, with none (*Stamp ownership*). A flow
     that already cleared or owes the stamp (`not_started`, `unknown`, a refusal with
     `stampCleared`) gets no second cancel, nor does one that threw: a begin that threw has already
     cancelled under its token, and a throw before begin sent nothing, so that stamp waits for the
     next sweep or the backstop. A tokenless cancel owed after a throw could be flushed after
     another phone's begin and clear its stamp (PR #978 review). Missing RPCs stop the sweep. A refusal from this phone's own plan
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
    another phone's live delete, whose stamp the re-run's begin then takes over (*Stamp ownership*);
    whichever delete gets there first finishes it.
  - **Grace from the latest begin (GOO-1052).** `deleting_at` keeps the first begin's time, so a
    kept delete the user began again on an old stamp read as past the grace at once: the sweep
    re-ran it and, on another `kept`, cancelled the stamp the user had just left to retry. The
    grace now counts from the stamp's latest begin. The server already records it,
    `private.entry_delete_begins.begun_at`, and the backstop's own one-hour grace counts from it;
    `entry_delete_latest_begins()` (backend decision 032) lets `loadStampedEntries` read it as
    `lastBegunAt`. A stamp is due once both it and its latest begin read as older than the grace
    plus the skew allowance. Re-stamping `deleting_at` on every begin, the issue's first idea, was
    rejected: it would move the backstop's clock, and an app that re-begins on every launch would
    never reach the 48-hour cap (GOO-1050). A record on the phone of its own begins was rejected
    too: it covers neither a relaunch within the grace nor another phone's begin, and the server
    already holds the time. The list is read again before each entry, so a begin made while the
    sweep worked through earlier entries, here or on another phone, is seen with its new time, and
    an entry no longer stamped is passed over. A database without the read answers `PGRST202`,
    and the grace counts from `deleting_at`, as before.
  - **Entries opened outside the feed (GOO-1053).** `loadAll` never reaches an entry detail
    holds by id (GOO-1047), so a cancel the sweep or a flush sent left that copy showing the stamp
    until it was reopened. `flushOwedEntryDeleteCancels` now answers the entries whose cancel went
    through, and the store's reload after a flush, from `loadAll` or the sweep, re-reads each of
    those it holds outside the feed (`reloadAfterEntryDeleteCancels`). The sweep's re-run already
    went through `deleteEntry`, which re-reads it.
  - **Owed cancels persist.** `entryDeleteOwedCancels.ts` writes every change to AsyncStorage
    (`goodparts.entryDeleteOwedCancels.v1`, a list per account: one `{entryId, stamp}` per token
    owed, or the bare entry id for a cancel owed with no token, the form builds before GOO-1050
    wrote), the store the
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
- **Stamp ownership (GOO-1050).** A stamp belongs to the begin that set it, until another begin
  takes it over. Each attempt makes a stamp token (`entryDeleteStamp.ts`, a v4 uuid) before begin,
  and the runtime binds it into begin, cancel and the owed cancel; the flow itself does not see it.
  `begin_entry_delete(id, stamp)` records it as the latest begin's (backend
  `private.entry_delete_begins.stamp`); `cancel_entry_delete(id, stamp)` clears the stamp only
  while that token is still the latest, and otherwise answers `cancelled` with `superseded` and
  changes nothing. So when two phones delete one entry, the later begin owns the stamp, and the
  earlier phone's failure can no longer clear it under the later phone's delete.
  - `delete_entry` takes no token. The flow removes the recording before it calls it, so a phone
    whose begin was taken over still finishes its delete: refusing it would leave a live entry
    without its recording once the phone that took over cancelled or failed (PR #978 review).
    Whichever phone's delete arrives first finishes it; the other's re-scrubs and confirms.
  - The token is made on the phone, not by the server, so a begin whose answer was lost is still
    cancelled under it: the cancel then clears this attempt's stamp if begin committed, and
    nothing if it did not or another begin has taken over since.
  - `deleting_at` keeps the first begin's time, which the backend's 24-hour backstop and its 48-hour
    cap count from. The backstop cancels with no token: a stamp that old has no live owner.
  - An entry can be owed a cancel under several tokens: a retry whose begin never reached the
    server owes its own, while only the earlier token still owns the stamp. Each is sent (a
    superseded one changes nothing); only a begin that answers `begun` forgets them all.
  - A stamp with no token (begun before GOO-1050, or by a build that fell back to the one-argument
    begin) has no owner to protect, so a token cancel acts on it.
  - Rollout: the migration merges before the OTA. A two-argument call the database does not have
    yet answers `PGRST202`, and `journalEntryDelete.ts` sends it again without the token, so the
    delete works on either side of the migration. Only `PGRST202`: a `42883` comes from inside a
    body that ran, and a retry would drop the ownership check. Builds before GOO-1050 call the one-argument
    forms, which ignore tokens (their begin still takes the stamp over), so such a build keeps the
    v1 race and no more.
- **Telemetry.** Sentry gets `flow: 'entryDelete'`, the entry id and a reason. It never gets
  content or the storage key, which carries the uid (GOO-1016). No PostHog event is added.
- **Admission.** `entry_deleted` now proves that no entry row exists, so it is in
  `PRE_INSERT_SERVER_REJECTIONS`. A take refused with it discards its upload.
- **Review parts and people, and Delete Person (GOO-1041).** Decided by Nick, 2026-10-11.
  - *When.* Only after a result of kind `deleted` (both receipts that say the entry is gone). The
    entry screen takes the entry's part and person ids as the delete confirm opens: its own rows
    once loaded, or otherwise a read it starts then, which the delete waits for, so a quick delete
    still has them (a failed read offers no review). On a receipt that leaves, the screen leaves
    first, so it never shows its loading and "not found" states while the review read runs. After
    the delete it reads fresh facts for them from the server (`entryDeleteReviewReads.ts`): each
    part row with `description`, `description_set_by` and `description_model_written_at`, how many
    `entry_parts` still link it, any `part_relationships`
    with a non-null `user_verdict`, any `part_suggestions` resolved to it; each person row with
    `kind`, `relationship_set_by` and `name_aliases`, and how many `entry_persons` still name it.
    Every read is pinned to the account the delete was offered to, and any failure offers nothing:
    the store's lists are the top N and stale, so they are never consulted.
  - *What qualifies* (`entryDeleteReview.ts`, pure): it still exists, nothing links it, and it was
    not shaped by hand. A part is shaped by a user description, a user verdict on a relationship,
    or confirmation from a suggestion. A description counts as the user's unless
    `description_model_written_at` proves the model wrote it: the migration that added
    `description_set_by` defaulted every existing part to `model`, the user's descriptions too, so
    that column alone is not proof; a person by a user relationship or a rename (a non-empty
    `name_aliases`, which a merge also writes). Only kind `person` is offered: the approved words
    say "people". Parts first, then people, each by name.
  - *The screen.* `app/entry-delete-review.tsx`, a pushed card so part management and person detail
    open above it. Its rows arrive through process memory under a route token, never as params,
    since they carry names. Nothing is chosen by default; Delete selected confirms (one row by its
    name, "Delete {name}?", the approved person title; several by count), deletes each in turn, and
    one read decides what went (`libraryDelete.ts`). Each delete names the account the review was
    offered to: `delete_person` by its header, `delete_part` (which reads no header) by the store's
    session check before the send, so an account switch between deletes stops the rest. No delete
    reloads the store: once the check has decided, the screen closes (person detail leaves on a
    success) and then reloads once for the batch, bounded by the store's reload deadline
    (`reloadAfterLibraryDelete`), so a stalled reload never leaves the screen busy and a reload
    never shows person detail's "not found" state before it leaves. A failure
    alert is not shown once its screen has closed. A row the read still finds is a
    failure even if its delete answered, and one it no longer finds counts as deleted even if its
    delete threw. A failed check counts all as failures.
  - *Delete Person.* Person detail's last row, people only, on Supabase. `delete_person` carries the
    expected-caller header; the same delete-and-check runs, and success leaves the screen with no
    alert. The backend PR adds the RPC (`person_not_found`, P0002, for a missing or another
    account's person). A database without it hides the row and the review's people for the run,
    silently, as `entryDeleteAvailability` does for the entry delete. The entry screen drops people
    (`offerableItems`) before deciding to offer, so a review that would hold only people is not
    offered.
  - *Telemetry.* Breadcrumbs with counts only (`entryDelete` / `library`), errors to Sentry tagged
    `personDelete` or `entryDeleteReview`. No names, no PostHog event.
- **No native change.** Only `src/` and `app/` change, and the fingerprint is unchanged.

## Known gaps

- **Two phones deleting one entry.** Accepted for v1; closed by GOO-1050 (*Stamp ownership*). If
  another phone is mid-delete when this one reloads, this phone still offers Delete for the stamped
  entry (*Kept deletes are retried*), and its begin takes the stamp over: the other phone's cancel
  then changes nothing, and its delete still finishes. What remains:
  - A build before GOO-1050 sends no token, so its cancel still clears any stamp.
  - The launch sweep's cancel after a refused begin carries no token, since that phone owns nothing
    it can prove. Begin refuses for a blocker (`entry_in_flight`) that `delete_entry` re-checks, so
    a delete still under way on another phone would be refused by the same blocker, unless the
    blocker cleared in between (that delete then fails as `delete_not_begun`).
  - A re-run that threw before its begin reached the server leaves the stale stamp to the next
    sweep, whose begin takes it over, or to the 24-hour backstop.
  - Rolling back to a build before GOO-1050 drops the tokened owed cancels from the stored list (it
    keeps bare ids only). Its launch sweep, which cancels without a token, still clears the stamps.
  - The sweep's re-run took over a stamp whose first begin was past the grace even when another
    phone had begun again since (`deleting_at` keeps the first begin). Closed by GOO-1052 (*Grace
    from the latest begin*): the sweep waits out the grace from the latest begin. A begin landing
    in the moment between the sweep's read and its re-run is still taken over, and either delete
    then finishes it.
- Reflections on other entries may paraphrase the deleted one, and nothing records which ones did
  (owner decision Q1). The web copy says so.
- A privacy request is no longer the only way to remove a person (GOO-1041): person detail has
  Delete Person, and the review after an entry delete offers the people that came only from it.
  Pets and places still have only the privacy request (Nick, 2026-10-11: people only for now). The
  delete-entry confirm now names the review and Delete Person; the web copy follows in PR C, after
  this OTA is verified, keeping the privacy request as the fallback for older installs.
- The flag that hides the action after a missing RPC lives in process memory, so a relaunch
  tries again. The copy says so: close and reopen the app later.
- Owed cancels persist across a relaunch (*Launch sweep*), except in a process whose read of the
  stored list failed, which keeps them in memory only. The next launch's sweep still finds the
  stamp itself and resolves it.
- The account-deletion receipt (`deleteAccountCopy.ts`, `partialMessage`) did not carry the
  provider sentence: `delete_account` reported only the count of `deletion_register` rows
  outstanding, never a per-provider status; the sentence names "this recording", one entry's; and
  its "nothing you wrote remains" is reviewed copy outside GRK-10. The operator's delete and access
  replies carry the sentence (GOO-654-LAUNCH.md).
  - GOO-1046 (2026-10-10) adds the status. `accountDeletion.ts` calls
    `delete_account(p_with_providers: true)`, which answers `{residue, providers}` in
    `entry_delete_provider_statuses`' shape (backend decision 032), and falls back to the
    no-argument form on `PGRST202` only. `summarizeDeletion` reads both answers, and
    `DeletionOutcome.providerCopiesUnconfirmed` is true only when the server reports a provider
    copy as `requested_unconfirmed`; an older server's count leaves it false, which the partial
    message's "recordings or transcripts" already covers.
  - `partialDeletionMessage` appends an account-level form of the sentence to the unchanged partial
    message only then (GRK-19 option A). It stays hidden behind
    `DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED = false` until App Compliance and Nick approve the
    wording. GRK-19 also asks whether "nothing you wrote remains" conflicts with it; option B
    would replace the message instead. When the flag flips, the goodparts-web help page
    (`help/account-and-devices`) quotes the partial alert and needs the same line.
  - GRK-19 decided (Nick, 2026-10-10). The partial message is replaced, live by OTA: "nothing you
    wrote remains" is withdrawn, since backups still hold typed entries and a voice user's
    transcripts are what they wrote. The signed-out title becomes "Journal deleted". The provider
    sentence says "We’ll ask it to delete them where we can": the drain sends the provider requests
    after the alert shows, and an orphaned upload has no delete call (it expires in 24–48 h). Its
    wording is approved, but the flag stays false until Nick has seen it on TestFlight. The help
    page quotes the new base message.
  - Nick turned the provider sentence on on 2026-10-11 (`DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED =
    true`), by OTA. The help page quotes it as what the alert adds when a provider copy may remain.

## Related

- backend `context/decisions/032-single-entry-delete.md`
- [008-ota-runtime-version](008-ota-runtime-version.md)
