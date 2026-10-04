# 033 — Home Summarizes What a Finished Entry Found

**Supersedes**, for Home only, the "deliberately no 'done' state" rule in
[feature-pipeline-visibility.md](../intent/feature-pipeline-visibility.md). The top-bar peek keeps
that rule. **Related**: [016](./016-foreground-analysis-handoff.md),
[018](./018-analytics-register.md), [022](./022-generated-backend-contracts.md),
[029](./029-posthog-v1-privacy-guardrails.md), GOO-381, GOO-763.

## Context

When an entry finished, Home gave no sign of what changed. Recent sits below the prompt cards and
the tool rows, so the in-flight row turning into the entry was usually off screen. The peek strip
vanished. The insight card changed only if a new insight outranked the old one. Server prompt cards
were swapped silently 15 to 80 seconds after 'enriched', because suggest-prompts deletes and
re-inserts every open enrich and gap_fill prompt. There was no haptic, no VoiceOver announcement and
no "new" marker. The "no done state" rule held while the processing card was replaced in view; it
stopped holding once Recent moved below the fold.

What an entry produces arrives in two phases. Its parts and people are linked by 'enriched'. The
`insight_entries` link appears about 75 seconds later, in the same window as the prompt rewrite and
the reflection (GOO-763).

The store cannot answer "new or updated" on its own. `loadAll` keeps only the top 20 parts and top
20 people by frequency, so a part this entry created (frequency 1) is usually missing from it. Since
GOO-620, reconcile stamps `first_seen` / `first_mentioned` with the entry's effective date,
`coalesce(occurred_at, created_at)`, and keeps the earliest. A part or person first seen at or after
that date is one this entry created.

## Decision

- **A card at the top of Home**, under the greeting and above the merge banner and insight card:
  "What this entry found". It covers the latest completion only, lives for the session, and is
  never persisted.
- **Trigger**: decision 016's transition rule. An entry id seen in the previous status snapshot in a
  non-enriched state, now 'enriched'. The first snapshot only records statuses, so an entry already
  done at launch never shows a card. An entry still in flight from a previous launch that finishes
  in this one does show one. Narrowed to takes: no card is made while a take is in flight (that
  take's own finish brings the next, and nothing may buzz or speak into a recording), and the
  card is shown only once its first read settles, which drops it, unseen and silent, when the
  entry is an import (`source = 'import'`) or carries an `occurred_at`. An account change clears
  the card; within the same account (a data-generation bump, such as a deferred merge claim
  landing, GOO-523) the current statuses stay the baseline so an entry in flight still finishes
  into a card, while a different account starts from nothing.
- **Phase 1**, at 'enriched': "Your entry about Teddy is ready" (the subject's name, from the store
  and then from the read) with "1 person · 2 parts (1 new)", or "No parts or people this time".
  A failed first read keeps the title and says "Couldn't load what it found".
- **Phase 2**, inside a 2-minute watch window: "New insight", "3 new prompts below", "Reflection
  ready", and "Possible match: Teddy and Theodore" for a new merge prompt (each distinct line once,
  two at most, then "+1 more possible match"). A merge line is a statement, not a question: the
  card only opens the entry, and the merge action stays in `MergeCandidateBanner` below it. A
  muted "Still looking for more…" shows until the window closes, and the card's accessibility
  label says it too. Items that never arrive are left out. The prompt count uses the list Home
  renders, without a prompt held back for a pending take (GOO-730).
- **One entry-scoped read**, `loadEntryFindings(entryId)`: the entry with its parts, people and
  their first-seen dates, the active insights citing it, its reflection and subject, in one
  PostgREST request. It runs when the card appears, again when the debounced prompt sync lands or
  the store's reflection changes, and at fallback offsets of 30, 75 and 120 seconds. Single-flight
  with one trailing read, at most 8 reads per card, nothing after the window except the first read
  (a completion found after its window, because the app was away, still gets one read and shows
  closed), nothing while the app is in the background whatever asks (a queued trailing read
  included), and one read on return to the foreground if the window is still open. A result
  lands only on the completion that asked for it: an entry analysed again has a fresh card that a
  slow read from the last one cannot fill, fail or dismiss.
- **New is by first-seen date**: `firstSeen >= effective date`. A null date counts as updated, and
  nothing is called new for a backdated entry, whose own past date is stamped on what it created.
- **Prompt novelty is by content**, `type|targetKind|targetId|targetId2|normalized text`, measured
  against the prompts on hand at 'enriched'. Only record-answerable types count as prompts;
  `disambiguate` prompts become merge lines.
- **Insights**: every insight citing the entry is reported as new. Synthesis deletes and re-inserts
  the user's insights on each run, so one citing this entry was written after it; "added to an
  insight" cannot be told apart honestly and is not shown.
- **Dismissal**: tap (opens `/entry/[id]`), ×, opening the entry from Home by another route (Recent,
  the first-completion handoff), the next take starting, an account change, or Home blurring after
  the card was shown on a focused, active Home with the window closed.
- **Haptic and VoiceOver**: one `notificationAsync(Success)` and one announcement ("Entry ready. 1
  person, 2 parts noticed.") when Home is focused and the app active at completion, once the first
  read settles, and never while a take is in flight. Late items already present at that first read
  are said in the same announcement ("… noticed. Reflection ready.") rather than as an update.
  Late items are announced after a 3-second quiet period (restarted by any change to what would be
  said, counts included), only items not yet spoken,
  at most twice per card ("Entry update: a new insight, 3 new prompts."). Counts only, never a name
  or entry text. No live region and no focus move. A card that appears while Home is not in front
  stays silent: 016's banner has already spoken. The haptic follows the OS setting; the app has no
  haptics toggle.
- **Motion**: a `Motion.gentle` fade and rise, only when Reduce Motion is off. Late lines appear in
  place without motion.
- **"New" chip** on server prompt cards that arrived since Home was last seen, by the same content
  key. The first focused view after a load seeds every prompt as seen. "Since last seen" ends when
  Home is left: another screen takes focus, or the app goes to the background (or the phone
  locks) on Home. Every prompt then present is marked seen. It marks and never reorders.
- **Privacy**: the card shows only the user's own rows, on device. Nothing new goes to PostHog
  (018, 029). A failed read is reported to Sentry with the tag `flow: entryCompletionFindings` and
  no entry id, content or breadcrumb. Lock Screen, Live Activity and push payloads are unchanged.
- **Supabase only**, like the letter and self-finding rows. Branch decisions live in covered `.ts`
  helpers under `src/components/journal/entryCompletion/`; the hooks hold the effects.

## Alternatives Considered

- **A toast or banner**: rejected. It is time-limited, a poor fit with the HIG for content someone
  may want to read; it is weak with VoiceOver; it cannot show data that arrives a minute later; and
  it would repeat 016's banner.
- **Navigating to the entry**: rejected. GOO-381 keeps automatic navigation to the first completion
  only.
- **A prompt id diff**: rejected. The delete-and-reinsert rewrite would count every prompt as new.
- **Store selectors for parts and people**: rejected. The top-20 limit misses what a new entry
  created.
- **`loadAll` on each refetch, or a new `entry_change_summary` RPC**: rejected as heavier than one
  scoped read, and the RPC would need a migration.
- **Polling `watchReflection`**: not needed; the same read carries the reflection.

## Consequences

- Home now has a done state; the top-bar peek still does not.
- The card can disagree with the insight card until the next `loadAll`.
- It covers the Supabase path only.
- An entry from a previous launch that finishes in this one gets a card, as does a take recorded
  on another device that this one watched finish. Imports and backdated entries never do, so a
  Rosebud or CSV import finishing across several reloads neither buzzes nor speaks.
- An entry that finishes while a take is in flight gets no card; the take's own finish brings
  the next one.
- The card appears with the first read (one request) rather than at 'enriched' itself, so it
  arrives with its haptic and never flashes for an import.
- At most 8 reads per finished entry, each one request for one entry.
- If suggest-prompts ever keeps ids stable, the content key still holds.
- A re-analysed older entry can report a part as new when it was first seen in a later entry,
  because reconcile keeps the earliest date.

## Status

- **Created**: 2026-10-01 (Phase: Build)
- **Status**: Accepted (Nick approved)
- **Ticket**: GOO-911
