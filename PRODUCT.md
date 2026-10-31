# Product

<!-- impeccable:product-schema 1 -->

This file is the shared product truth for GoodParts: the mobile app here, and the website
(`apps/goodparts-web`), which references it. Everything here is shipped code, live store state
or a recorded owner decision (Nick, 2026-10-29); the one fact still marked **(inferred)** waits
on him.

## Platform

adaptive

Confirmed by Nick (2026-10-29). One Expo app ships to both stores, and its shell follows each OS: the tab bar is a SwiftUI
`TabView` on iOS (Liquid Glass on iOS 26 and later) and a Jetpack Compose `NavigationBar` on
Android (`src/components/navigation/NativeTabBar.ios.tsx`, `NativeTabBar.android.tsx`). The
screens inside are one shared design. iOS leads: the home-screen widget, the Live Activity and
Sign in with Apple's revoke are iOS only.

## Users

People who reflect on their inner life in the terms of Internal Family Systems and want to do
it by talking, not typing, without a therapist in the room or the discipline a paper notebook
takes. The moment of use is mid-feeling: someone who will talk for four minutes but will not
type for four (`context/intent/project-intent.md`).

The marketing target (therapy clients and journalers who will not manage another tool) is a
thesis, not evidence: no user research has run yet (wiki: `goodparts-gtm-roadmap`).

**Clinicians and therapists** are a confirmed secondary audience (Nick, 2026-10-29): people who
work in IFS or alongside it and may meet GoodParts through a client or recommend it. Nothing is
built for them. There is no practitioner programme, no clinician account and no way to share
entries with a therapist; never claim or imply one.

## Product Purpose

GoodParts is a voice journal that journals back. A person speaks an entry; the app writes it
down, then reads it back as structure: which inner parts showed up, who and what came up, how
those threads connect to entries from weeks before, and what might be worth sitting with next.

It keeps four things for the user:

- **Entries:** what they said, in their own words, with filler and false starts tidied.
- **Parts:** the recurring inner voices the entries reveal, each with a role (Manager, Exile,
  Firefighter, Protector or Unknown), a description and a history of when it spoke.
- **Mentions:** the people, pets, places and situations that come up, with the relationship and
  how warm or tense the speaker sounds toward each.
- **Insights:** observations drawn across entries, never from one alone.

Success is a person who records, opens what came back, and returns: the catalog that compounds
across entries is the value, not any single entry. The draft targets (Insights opened after a
first entry, Day-7 retention, free-to-Pro conversion) are goals with no measured baseline.

## Positioning

- **Speaking beats typing.** The keyboard is the reason most entries never get written; the
  app removes it.
- **The pattern is the product.** A notebook does not notice that the voice called "the
  planner" in March is the one called "the fixer" in June. GoodParts detects parts on its own,
  with no part library, tags or templates, and recognises a returning part instead of logging a
  duplicate.
- **The user's word is final.** Renames, merges and deletes of parts and people stick: names
  redirect through aliases and generated prose follows. A raw transcript is never rewritten.
- **Self is not a part.** Self is never modelled as one more part; it shows as a stance over
  time (`context/decisions/017-self-is-not-a-part.md`).
- **A companion, not a therapist.** Neighbouring products sell an "AI therapist"; GoodParts
  refuses that posture outright.
- **Privacy as a feature.** The content is a person's most private material, and that limits
  what the product may do with it.

## Operating Context

- **The shell:** four tabs, Journal, Mentions, Parts and Insights, with Settings reached from
  them, not the tab bar (`app/(tabs)/_layout.tsx`).
- **First run:** nine steps: welcome, collection consent, analytics consent, what IFS is, how it
  works, permissions, a first part, a focus, the first recording
  (`src/components/onboarding/onboardingStepCopy.ts`).
- **Recording:** a normal take runs in the foreground only. On iOS it stops when the app leaves
  the foreground; on Android when the OS silences the mic, or after a 10-second grace. The one
  exception is the opt-in Android Eyes-closed mode (Settings), which keeps a take alive when the
  display locks or turns off; audio-focus loss still stops it (`src/services/recordingLiveHooks.ts`,
  `context/intent/feature-voice-journaling.md`). There is no live transcript.
- **Transcription:** in the cloud, through AssemblyAI's EU endpoint, after a disclosure in
  onboarding. The on-device engine exists but is not selectable in v1
  (`ON_DEVICE_TRANSCRIPTION_SELECTABLE = false`, `src/services/transcription/transcriberConfig.ts`).
- **Analysis:** an entry moves through cleaning, analysis, person detection and mapping; the app
  shows progress through those four stages (`src/data/entry-stage-keys.ts`, generated from the
  backend) and the entry is complete at mapping. Post-enrichment (prompts, part summaries) runs
  after completion and is never shown as unfinished processing.
- **Insights** unlock at 6 entries on 3 different days spanning 7 days
  (`src/data/insight-eligibility.ts`, generated from the backend).
- **Prompts** come from the user's own content; anything stored can be tapped to reflect on.
- **Accounts:** anonymous by default; Sign in with Apple or Google is optional. An anonymous
  account unused for 12 months is deleted.
- **Locks:** Face ID or the device's biometric lock, optional.

## Capabilities and Constraints

- **Stores:** live on the App Store as "GoodParts: Voice Parts Journal" (released 2026-10-11)
  and in production on Google Play (1.0.3, `versionCode` 20, per `scripts/play-status.mjs` on
  2026-10-29). iPhone only, iOS 18 or later; `supportsTablet` is false (`app.json`).
- **Pricing:** GoodParts Pro, $4.99 a month or $34.99 a year; no lifetime purchase. From 1.0.4
  on iPhone, the free model is a 3-day App Store trial on Annual, offered only to an eligible
  Apple ID; recording needs Pro, a trial included (decision 042). On Android it is 5 entries in
  total (`src/data/trial.ts`). Pro gates recording past the trial and nothing else. The server
  still refuses a sixth entry without Pro on both platforms.
- **Deletion:** delete one entry, delete all data, or delete the account. Single-entry delete
  is live: `DELETE_ENTRY_COPY_REVIEWED` became true in f0e38dd82 (2026-10-09), and both store
  builds of 1.0.3 (iOS 106, Android `versionCode` 20, built from 7d888c604 on 2026-10-15) carry it.
  It removes the entry, its recording and transcript, and the insights and prompts that cite or
  quote it, then checks each is gone. Parts and people it mentioned stay
  (`src/components/journal/deleteEntryCopy.ts`).
- **Encryption:** per-user keys are rolling out (backend decision 031) but are not finished.
  Shipped copy says "Encrypted in transit" (`app/settings/privacy.tsx`); never claim full
  encryption at rest until the rollout completes.
- **Contracts:** the stage order, the insights bar and admission rejection codes are generated
  from the backend; the app copies are never edited by hand.
- **Releases:** an OTA reaches only installs on the same runtime fingerprint. A store build is
  needed only when the fingerprint moves: native modules, native config, `app.json`, `eas.json`,
  the lockfile, or `package.json`'s `scripts` field. Of `package.json` only `scripts` hashes
  directly; a JS-only dependency, devDependency or override change leaves it unchanged
  (`scripts/check-dependency-bump.mjs`). Measure it rather than assume it.
- **Not part of the product today:** the ChatGPT connector. Its code remains, but it has been
  shelved since 2026-10-13. The app and the website both treat it as off; never market it.
- **Terminology:** Entries, Parts, Mentions, Insights; part roles Manager, Exile, Firefighter,
  Protector, Unknown; "Self" only for Self.

## Brand Commitments

- **Name:** GoodParts, one word, capital G and capital P, everywhere. Domains and handles stay
  lowercase (`goodparts.ai`).
- **Voice:** warm, not clinical; curious, not addictive; a companion, not a therapist.
- **Stance, verbatim:** "GoodParts is for journaling and self-reflection. It is not therapy, not
  a therapist, and not a crisis service." (`src/data/appStance.ts`, matched to the website).
- **Shipped lines to keep:** "You are many parts.", "There are no bad parts.", "Speak, then
  listen.", and the one-liner "A voice journal that journals back."
- **Copy rules:**
  - No therapy, diagnosis, treatment or medical claims.
  - No urgency or scarcity, and no "addictive".
  - No streaks or metric surfaces about inner experience (decision 018). A count such as
    "12 parts." stays, as orientation.
  - No spaced em or en dashes in user-facing copy; Vale enforces it
    (`.vale/styles/GoodParts/`).
- **IFS naming:** "inspired by IFS" (Nick, 2026-10-29), never "informed by", "IFS therapy" or
  anything implying endorsement by the IFS Institute. "Internal Family Systems" may be spelled
  out where IFS is explained.
- **Retired, never reuse:** "Therapy journaling with AI", "Voice journaling meets IFS therapy",
  "No audio leaves your phone".

## Privacy Promises

Copy says only what is true today (the privacy correction, 2026-10-08). As shipped
(`app/settings/privacy.tsx`):

- Recordings go to AssemblyAI's EU endpoint, and the uploaded copy is deleted after hand-off
  ("best-effort"). The AssemblyAI account is opted out of its model-training program.
- Journal text is analysed on Amazon Bedrock in us-east-1 with Bedrock's data retention mode set
  to none and invocation logging off; AWS states Bedrock does not train on prompts or outputs.
- "We never use your journal to train AI." "We never sell your data or show ads."

Single-entry delete is in a released build (see Capabilities), so its trust line may be used:
"Delete any entry, and we double-check it's removed.", with the fine print "Backups clear within
7 days. Parts and people stay until you change them." Cite the 1.0.3 release where a claim needs
a source.

Never claim that "everything made from" an entry is deleted, that parts or people are
"reviewed", or that data is never combined between the company's apps.

## Crisis Handling

An on-device phrase check reads the transcript, summary and reflection, and matches broadly on
purpose: "I'm not suicidal" still matches. A match shows one card that cannot be dismissed ("If
you need someone now": call 988, text 988, helplines outside the US), and records nothing about
it: no analytics, no logs. The card is a UI check only; it does not change the analysis.
Separately, the worker's crisis gate checks the raw and cleaned transcript, and an entry it
flags gets no parts and no insights, only a safe summary. The two can disagree: a match found
only in the generated summary or reflection shows the card beside ordinary analysis
(`context/decisions/019-crisis-signal.md`, `src/data/crisisResources.ts`,
`backend/worker/src/stages/analyze.ts`). The terms come from
`packages/crisis-signal/` at the repo root; never edit a copy. The review behind it is the
owner's, never "licensed clinical review".

## Evidence on Hand

- **Real:** the shipped app and its copy, the live store listings, the legal and help pages on
  `goodparts.ai`.
- **Absent, never to be invented:** testimonials, reviews, ratings, user counts, outcome data,
  clinical validation, press and partner logos. Production has no external users yet; its
  accounts are the founder's own test accounts. The landing page draft's quotes are
  placeholders.
- **Name:** the same name is also an unrelated consumer brand outside software; the software
  trademark classes are clear.

## Product Principles

1. **Talking is the input.** Every screen shortens the path from a feeling to a recorded entry,
   then shows what came of it.
2. **Patterns over entries.** The catalog that compounds across weeks is the value. Show
   connections, not scores.
3. **The person decides.** Detection proposes; a correction the user makes wins and stays.
4. **Say only what is true.** Privacy, deletion and encryption copy match what the system does
   today, never what it will do.
5. **A companion, never a clinician.** No therapy claims, and safety comes before analysis
   when an entry needs it.

## Accessibility & Inclusion

The content is personal and sometimes painful, so the app has to work for someone who is
upset: the crisis card cannot be dismissed, and recording needs no typing. No formal standard
is set beyond that **(inferred)**; `DESIGN.md` records how the incumbent theme handles type
size, contrast and motion.
