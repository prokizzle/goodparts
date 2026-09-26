# 019 — Crisis signal: a quiet card, lean recall, and no trace

**Status:** decided (GOO-649), 2026-09-18
**Related:** 015 (cloud analysis and the privacy posture), 018 (analytics register),
008 (OTA runtime version), GOO-377

## Context

Nothing in GoodParts noticed when an entry said the user wanted to die or hurt themselves.
The only crisis resource in the product was one sentence on the marketing site's disclaimer
page. Rosebud's CARE benchmark (April 2026) made crisis handling an expectation for any AI
journal.

## Decision

- **A phrase lexicon on the device, over completed text.** `src/services/crisisSignal.ts`
  matches whole words in the transcript, the summary (`analysis.summary`) and, since GOO-763,
  the IFS reflection (`analysis.reflection`). It returns a category label and never a score.
- **Lean recall, no negation handling.** "I'm not suicidal" shows the card. A false alarm
  costs one quiet card; a miss could cost far more, and negation rules also swallow
  "I'm not sure I want to live". Phrases that are mostly everyday speech (bare "can't go
  on") are still left out.
- **One surface.** A card on the entry detail screen, above the feel and the reflection,
  shown whenever the entry matches, not dismissible, nothing persisted. No badge, count or
  indicator anywhere else: 018 applies in full.
- **No trace.** No breadcrumb, analytics event, log or backend write records that an entry
  matched or that a resource was tapped. That fact is health information the privacy
  posture in 015 never covered collecting. `openExternalLink`'s default `report` would
  write the URL into a Sentry breadcrumb, so the card opens links through
  `createLinkTaps(openCrisisResource)`, whose openers are `silentLinkOpeners` (no report);
  only the latest tap reports and nothing is written after the screen closes. Sentry touch
  breadcrumbs carry only host names, because the app
  has no component-annotation plugin and user-interaction tracing is off; the card must
  not set `sentry-label` or a `displayName`. Session replay masks all text.
- **US-first resources with a worldwide fallback.** 988 by call and text, and
  findahelpline.com. Locale detection needs `expo-localization`, a native module that
  would move the fingerprint (008) and cut OTA updates to every shipped build.

## What this does not do

It does not make the model's response safe. CARE measures how a model responds, and the
worker can still write an ordinary IFS reflection over an entry about wanting to die. That
is a worker change (prompt guidance, and a safe reflection or none for flagged entries),
filed as its own ticket. The lexicon should be reviewed by someone with clinical
experience before it grows past its first cut.

## Consequences

- Growing the lexicon is a one-line change plus its test row; the table test proves every
  phrase flags its own category.
- Any future wish to count, chart or report crisis matches is a new decision against this
  record and 018.

## Review, 2026-09-25 (GOO-665): owner path, not clinical review

The owner decided no clinician will be hired. This review is the owner's best judgment,
with the residual risk accepted in writing under the same standard as GOO-711. Never
describe it as licensed clinical review.

One premise above had changed. Since GOO-664 a match does more than show the card: the
worker also puts the entry into crisis mode (no parts, no insights, the safe summary). A
false alarm now costs that entry's analysis. Lean recall still stands, because a miss is
still the worse error, but idioms whose only reading is benign no longer trigger.

- **Added** (clear first-person ideation or method): "unalive myself", "unaliving myself",
  "hang myself", "shoot myself", "end my own life", "rather be dead", "wish I could die",
  "never wake up", "hope I don't wake up", "don't want to wake up", "no point in living",
  "no point living", "tired of living", "tired of being alive".
- **Benign idioms removed before matching** (`BENIGN_IDIOMS`): "take/taking my life for
  granted", "kill/killing myself laughing", "die/died of embarrassment". Only the idiom's
  span is removed, so a real phrase elsewhere in the same entry still matches. This is
  not negation handling: "I'm not suicidal" still matches.
- **Left out on purpose:**
  - bare "kms": mostly joking, and a false alarm now costs the analysis;
  - bare "overdose" and "jump off a bridge": third-person and figurative uses dominate;
  - "not wake up": it matches "did not wake up until 10";
  - bare "can't do this anymore": everyday speech.
- **Kept as an accepted false positive:** "end it all and go home". Any exclusion wide
  enough to catch it would also hide "end it all" said in earnest.
