# Feature: Privacy Controls

## What

A journal holds the things a person has not said out loud anywhere else. The privacy
controls are the user's levers over where those words go, who can open the app, and
how to get everything back out or destroy it.

**Choosing where transcription happens.** The user picks between two ways of turning
their voice into text:

- *Cloud* — the recording is sent off the device, transcribed, and then deleted. It is
  instant and there is nothing to download.
- *Private, on-device* — the recording never leaves the phone and works with no
  network. It requires a one-time model download before the first entry.

Cloud is the recommended default. The choice is made during onboarding — the first
point at which the user could send anything off-device — and can be changed at any
time in Settings. Switching to Private starts the download immediately so the user is
not left unable to record. When only on-device transcription is available, no choice
is presented at all.

**Consent for sending audio off-device.** Choosing Cloud, whether in onboarding or in
Settings, *is* the consent. If a recording would go off-device with no consent on
record, the app asks before opening the microphone rather than after. Declining
switches the user to on-device transcription permanently; it does not silently upload
anyway and does not lose the take the user was about to make. The upgrade gate is
checked before this prompt, so the consent question is never used as a way around a
gate.

**App lock.** The user can require Face ID, Touch ID, or the device passcode to open
the app. When enabled, the app locks whenever it leaves the foreground and asks to
unlock on return. Enabling it requires passing the biometric check once, so nobody can
lock a journal they cannot themselves open. If the device has no biometrics or
passcode set up, the app says so instead of enabling a lock that cannot be satisfied,
and if the lock is somehow reached on a device with nothing enrolled, it opens rather
than trapping the user out of their own journal. Turning the lock off while the app is
in the background takes effect on return. The iOS question widget, on unless turned off, shows
only a generic placeholder while app lock is enabled, never the journal prompt (decision 034).

**Export.** The user can export the journal data currently loaded in the app — transcripts,
detected parts, people, and insights — as a single JSON file, shared through the
normal system share sheet. The screen shows live counts of what will be included
before the export runs. Older or unloaded records may be missing; the export is not a
complete account backup. The JSON identifies its loaded-data scope and account uid. Audio
files are not included. Export needs no account, no
support request, and no waiting period.

**Deletion.** A signed-in user can permanently delete their account, along with their
entries, parts, the people they've mentioned and their insights. Recordings or transcripts
that could not be confirmed as removed are recorded for removal, and the app says so rather
than claiming they are gone. Backup copies are erased on the privacy policy's schedule, and
the transcription provider may hold copies until its own retention period ends. The action
is confirmed first and described plainly as irreversible. After deletion the app returns to a clean, usable state rather than
showing the deleted user's data until the next launch.

**What the account covers across apps (GOO-849, GOO-892, SAT-137).** Export (Settings › Privacy
& data › Export your data) reads the whole account from the server, not only what the device has
loaded, and the signed-in delete removes the whole Feeling Mindful account. Both cover anything
saved to the account in Simple Rituals; data Simple Rituals keeps in its own storage is not
reached, and the dialog says so. The export list also names BecomingOne history, which an earlier
BecomingOne build could have saved to the account. BecomingOne and Shanks Awareness Training are
now anonymous-only and keep reflections and meditation history only on the phone (BOI-42,
SAT-135, SAT-139), so a GoodParts account can never be theirs. The export list does not name
Shanks, and the delete dialog names neither app (GOO-1100, wording approved by Nick on
2026-10-15). The dialog's apps and
nouns come from `account-deletion-scope.json`, where both are marked `keepsDataOnDeviceOnly` and
`inGoodPartsDialog: false`, and its tests fail when the copy and the manifest disagree.

**The privacy explainer.** A dedicated screen states, in the user's own language,
what happens to their words: voice is transcribed to text, our transcription provider account is opted out of model training and we never use journal content to train AI;
on-device transcription keeps audio on the phone and works offline; entries sync over
an encrypted connection to a space only their account can read; currently loaded journal data can be
exported as JSON; and the app is funded by subscriptions, never by ads or
by selling data. Settings distinguishes a signed-in account from an anonymous session: an anonymous uid
does not imply recoverable backup. The account card explains that sign-in preserves access
when a session is lost or the user changes devices. Unverified identity is shown separately.
Sign-in asks the user to finish any starting, live, or saving take first. While sign-in
is in progress, new recordings are blocked until it finishes so takes cannot be stranded by the switch.

The Supabase session is stored in SecureStore with iOS `AFTER_FIRST_UNLOCK` accessibility so
background refresh can read it after the first device unlock. Existing session keys migrate to
the corrected class by write, read-back verification, then removal of the old keys; see
[session accessibility migration](../decisions/035-secure-session-accessibility-migration.md).

## Why

The app asks people to say things about themselves that are hard to say. That only
works if the answer to "where does this go?" is available before they speak, in plain
words, and if the answer can be changed later.

The engine choice is a privacy control first and a performance choice second, which is
why it lives under Privacy & data rather than under a general settings list. Cloud is
the default because a several-hundred-megabyte download before a first entry loses
most new users; Private exists because for some people no cloud is acceptable, and for
them the trade-off of a download and a slower first run is worth it. Making the choice
during onboarding rather than at first record means consent is given calmly, not
under the pressure of having just decided to journal.

Declining consent switches the engine rather than blocking recording because refusing
to send audio off-device should never mean refusing to journal.

App lock exists because phones are handed to other people. Its failure modes are
deliberately asymmetric: the app would rather open for the owner than lock a person
out of their own journal, so an unenrollable device fails open and a lock turned off
elsewhere is honoured on return.

Export and deletion are not compliance checkboxes here. A user who cannot leave with
their data has not really been given it, and a user who cannot destroy it has not
really been given a private place to think.

## Acceptance Criteria

- The user is asked, during onboarding, where their words should be transcribed, with
  both options and their trade-offs described before either is chosen.
- The chosen engine can be changed later in Settings, and Settings shows which is
  currently active.
- Choosing Private starts the required download at that moment, not at first record.
- No recording is sent off-device without a recorded consent choice; if one is
  missing, the user is asked before the microphone opens.
- Declining that prompt switches transcription on-device and does not send the
  recording.
- Where only on-device transcription is available, no engine choice is shown.
- Enabling app lock requires a successful biometric or passcode check first.
- With app lock on, leaving and returning to the app requires unlocking again.
- Attempting to enable app lock on a device with nothing enrolled explains why it is
  unavailable instead of enabling it.
- Turning app lock off releases the user on their next return, even if the app locked
  while backgrounded.
- Export produces a single JSON file containing transcripts, parts, people, and
  insights, shareable through the system share sheet.
- The export screen shows the current counts of what will be exported.
- Export failure is reported to the user rather than failing silently.
- Account deletion is confirmed before it runs, is described as permanent, and leaves
  the app in a working, empty state afterwards.
- The privacy screen states what happens to recordings, that they are never used to
  train AI, that data is encrypted in transit, that export is available, and that the
  app has no ads and does not sell data.

## Related

- [036 — iOS privacy manifest](../decisions/036-ios-privacy-manifest.md) — collected-data
  declarations follow the verified App Store label and ship with the next native build.
- [002 — On-device transcription](../decisions/002-on-device-transcription.md) — the
  Private engine behind the choice above.
- [003 — Cloud transcription](../decisions/003-cloud-transcription.md) — the Cloud
  engine behind the choice above, and how consent is enforced at upload.
- [004 — Supabase over Firebase](../decisions/004-backend-supabase-over-firebase.md) —
  where synced entries live and what account deletion reaches.
- [Voice journaling](feature-voice-journaling.md) — the recording flow these controls
  sit in front of.
- [Onboarding](feature-onboarding.md) — where the transcription choice is first made.
- [Fail-safe destructive gating](../knowledge/patterns/fail-safe-destructive-gating.md)
  — how the app decides whether deleting a user's uploaded audio is safe.

## Status

- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active
- **Note**: Documented from existing implementation

### September 2026 launch clarification (GOO-654)

For v1, on-device selection is disabled: the earlier engine-choice description is not the
shipped choice. Cloud authorization explains transcription, storage, analysis and recipient
categories; older disclosure grants must be renewed before the next recording. Settings
provides the consumer-health policy and a request channel for withdrawal, access, deletion
and appeals. Account-wide withdrawal is an operator-handled request, not a local engine
switch. Its enforcement must pass the [launch checklist](../../../goodparts-web/GOO-654-LAUNCH.md)
before release. Optional ChatGPT sharing has its own authorization.

### September 2026 self-service withdrawal (GOO-687)

Signed account holders can withdraw or restore future collection and optional sharing in
Settings. The server RPCs are authoritative across devices; local cloud consent is only a
cache, and a failed authority read fails closed for cloud submission. Withdrawal preserves
existing entries and subscriptions.

### October 2026 server consent ledger (GOO-893)

Each cloud grant is now recorded on the server (`public.consents`) against the exact disclosure
version and text hash, with the surface it was given on. The device sends it when it can and never
holds recording or an upload for it; a reinstall or a sign-in on another device restores a live
grant for the current disclosure only, so a person is never treated as consenting to wording they
did not see. Withdrawing collection revokes the server record and forgets the device grant; a
restore asks again. Collection and sharing are separate rows; the app writes collection only, as
the ChatGPT connector's consent page does not record a sharing grant yet. Decision 003 (GOO-893
amendment) has the rules.

### October 2026 analytics revoke across devices (GOO-1015)

An analytics yes is a server grant like collection's (GOO-969), and turning analytics off on any
device revokes it for the account. A device can say yes while another device's off has not reached
it yet. Each grant therefore names the newest revoke its device had seen: the revoked ledger rows,
the account's off marker, and its own recorded off. The server refuses a grant made past a newer
off the person set, whatever the device's clock says, so an off from one device is never undone by
a stale yes from another. When a device could not read the marker, its grant claims nothing and
the server compares timestamps alone. Server instants are read at millisecond precision on every
JS engine.

### October 2026 single-entry delete (GOO-1040)

A person can delete one entry from its menu. The app checks that the entry, its recording and
transcript, and the insights and prompts that cite or quote it are gone, and lists anything it
couldn't confirm instead of calling it gone. Part and person summaries refresh. Parts and people
stay until the person changes them, deletes them, or deletes them from the review below. The action shows only while its copy is marked reviewed
(`DELETE_ENTRY_COPY_REVIEWED`, true since Nick's approval of 2026-10-09 with App Compliance's
GRK-13 edits), and decision 038 has the rules.

### October 2026 review parts and people, and Delete Person (GOO-1041)

After a confirmed entry delete (the "Entry deleted" receipt, with or without exceptions), the
receipt can offer **Review parts and people**. It lists the parts and people that came only from
the deleted entry: no other entry links them, and the user never shaped them by hand. A part is
shaped by a description the user wrote, or one not proven to be the model's (an older part's
`description_set_by` reads `model` by default, so `description_model_written_at` decides), a
verdict on one of its relationships, or confirmation from a suggestion. A person is shaped by a
relationship the user set, or a rename or merge. Only people are offered among mentions. What
qualifies is read fresh from the server after the delete, never from the app's cached lists, and
a failed read offers nothing.

Nothing is chosen by default and nothing changes unless the user deletes. Each row can be kept,
marked for delete, or opened to rename or merge it. Deleting asks first ("Delete {name}?" for one
row, a count for several), deletes each row in turn under the account the review belongs to, and
then checks with the server which are gone; anything still there is reported as not deleted.
A person's own screen has **Delete Person**, with the same check. On a database without the person
delete, people are left out, and no review is offered when only people would be in it. The words
were approved by Nick on 2026-10-11; decision 038 has the rules.

### November 2026 no analytics or cloud transcription on Test Lab devices (goodparts-p71g)

Play's pre-launch report runs every new Android build on Firebase Test Lab devices, and its robots
were recorded as if they were people. On a Test Lab device the app builds no PostHog client, so
an analytics yes captures nothing, and no take is sent to cloud transcription. A device counts as
Test Lab when its `firebase.test.lab` system setting reads "true", or when its build matches the
pre-launch robot GOO-1112 identified. A failed check counts as a person's device, so no person
loses a feature to it. The rule lives in `src/services/testLabState.ts`.
