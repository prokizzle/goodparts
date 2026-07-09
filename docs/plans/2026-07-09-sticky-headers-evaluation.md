# Sticky headers evaluation — journal feed, parts, mentions (GOO-321)

**Date:** 2026-07-09
**Scope (per issue):** evaluate sticky headers for the journal feed, parts list, and
mentions views only. No implementation unless the evaluation recommends it.

## Verdict: skip the three column/section headers; pin the home top **action bar**

None of the three *column/section* headers carry **scroll-varying orienting
information**, which is the one thing a sticky *list* header buys you. A sticky header
earns its permanent slice of a phone viewport only when the pinned content answers
"where am I now" as the list moves underneath it — a day/date, an A–Z letter, a section
label. All three of these headers are static screen titles, so pinning them costs real
estate and returns nothing.

**One thing on the home feed does deserve to stay put, and it was implemented:** the
`JournalTopBar` (logo + activity/settings/Pro + the live processing ring). That's not a
sticky *list* header — it's a **fixed app header**, valuable for *control access* (reach
nav + watch the in-flight indicator without scrolling to the top), not orientation. It's
now lifted out of the FlatList `ListHeaderComponent` and rendered as a fixed bar above
the feed (owning the safe-area top inset; the list drops it). This sidesteps the
SectionList refactor and the record-card-freeze problem entirely.

| View | Header today | Sticky value | Verdict |
|------|--------------|--------------|---------|
| Journal feed | `JournalDayHeader` — a per-filter title + loaded-row count ("Recent · 42 entries"), the **last child of one large `ListHeaderComponent`** | Low — doesn't vary with scroll position (only with filter / pagination count); the feed is a single flat list, not day-sectioned | **Skip** |
| Parts | Static block: "PARTS" eyebrow + "N parts." (32pt display) + instructional subtitle | Low — the tab bar already says you're on Parts; short, unsectioned catalog | **Skip** |
| Mentions | Static block: "MENTIONS" eyebrow + "N mentions." | Low — same shape, flat/unsectioned list | **Skip** |

## Why not, per view

- **Journal feed.** The candidate element (`JournalDayHeader`) is a static-per-filter
  label plus a count. That value doesn't change as you scroll, so pinning it conveys
  nothing new while eating ~40px. It's also the last child of a single giant
  `ListHeaderComponent` (top bar, greeting, the live-Whisper `RecordHeroCard`, insight,
  filter rail), so `FlatList stickyHeaderIndices={[0]}` would freeze that **entire
  block** — including the live record card — at the top. There is no cheap flag to flip.
- **Parts / Mentions.** Plain `ScrollView`s whose header is a tall static title. The
  header is always child index 0, so `stickyHeaderIndices={[0]}` *would* work cheaply —
  but the payoff is nil: a short list the user rarely scrolls deep, and a redundant title
  the tab bar already provides.

## The one candidate worth naming: a sticky filter rail (still marginal)

The genuinely defensible sticky element on the journal feed is **not** the day header —
it's `JournalFilterRail` (the role-filter chips). A pinned filter gives *control access*
while scrolling a long feed, not orientation. It's the only "keep it in reach" case here.
It stays a **future** item, not a now, because:

- Filtering is client-side over the loaded set, and `onEndReached` pagination is gated to
  `filter === 'all'` (`app/(tabs)/journal.tsx`). A sticky rail wouldn't lazy-load matches
  under an active filter, so its usefulness is capped at re-filtering already-loaded rows.
- It's a distinct, larger feature (pull the rail out of the shared `ListHeaderComponent`,
  give it its own pinned slot), not part of "make the existing header sticky."

## If a sticky header is ever built later

- **Journal:** ship **day/date sectioning first** (that's the real orienting value), then
  sticky headers fall out naturally: convert the feed to `SectionList`, move
  `JournalDayHeader` into `renderSectionHeader`, keep the big block as a non-sticky
  `ListHeaderComponent`. `onEndReached` + `FeedFooter` carry over. Do **not** use
  `FlatList stickyHeaderIndices` (freezes the record card).
- **Parts / Mentions:** only after defining real groups (A–Z or by type). Until then a
  sticky header has nothing to label. If forced, `ScrollView stickyHeaderIndices={[0]}` on
  the always-first header View suffices (no computed index needed).

## Cross-cutting caveat for any future implementation

The parts and mentions screens use `contentContainerStyle={{ paddingTop: insets.top + 10 }}`
with **no `SafeAreaView`** (the journal feed no longer does — its fixed top bar now owns
`insets.top` and the FlatList uses `paddingTop: 10`). Sticky content pins to y=0 of the
scroll frame — the physical top edge, under the status bar/notch — not below `insets.top`.
Any *sticky list* element on parts/mentions must therefore carry its own `paddingTop:
insets.top` (or the screen must move to `SafeAreaView`), or the pinned header slides under
the clock/battery. The journal top bar already handles this (it's a fixed header outside
the scroll, with `paddingTop: insets.top`). Also note `SectionList`'s `stickySectionHeadersEnabled`
defaults to **false on Android** (true on iOS) — pass it explicitly. Repo versions:
`react-native 0.85.3`, `expo 56.0.12`, `react-native-safe-area-context 5.7.0`.

## Recommendation

1. **Done:** pin the home `JournalTopBar` as a fixed app header (implemented) — the one
   home element that earns staying put (control access + live processing ring).
2. **Leave the three column/section headers** (journal day header, parts, mentions) as
   normal scrolling blocks — no scroll-varying value.
3. If journal *orientation* is later wanted, do **day sectioning → SectionList sticky
   section headers**, not a sticky static title.
4. Treat a **sticky filter rail** as the only remaining standalone candidate, and only
   once filter-aware pagination makes it pull its weight.
