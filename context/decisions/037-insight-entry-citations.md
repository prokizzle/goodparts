# 037 — Insight entry citations are id tokens, rendered client-side

## Context

GOO-455: insights cite the entries behind a claim. The model can only cite by the prompt's
numbering, "(entry 3)", and only the worker's synthesize stage knows which entry that ordinal
meant. The client's `evidence` array is the cited subset, not the prompt list, so it cannot
resolve ordinals itself.

## Decision

The worker (`tokenizeEntryRefs` in `backend/worker/src/stages/synthesize-memory.ts`) rewrites
each resolvable ordinal into a stable `[entry:<uuid>]` token before storing the insight. An
out-of-range ordinal stays as written: degraded prose beats a link to the wrong entry. GOO-511
added the prose form ("In entry 11, …").

The app owns the presentation. `src/components/journal/insightRefs.ts` parses the tokens; the
insight detail screen renders them as links to the entry, labelled by its title, else its date,
else "an earlier entry", and never the id or the ordinal. Cards, copy/share text and speech
flatten them through the same parser. Legacy text with no token falls through as prose.

## Amendment — 2026-10-08 (GOO-1010)

The token replaces "(entry N)" including its parentheses, so a bare title landed mid-sentence
with no punctuation. A citation now always reads as a parenthetical:

- `splitCitations` returns `text` and `refs` segments. Tokens separated only by whitespace,
  commas or semicolons, or already grouped in one parenthesis, form one group:
  "(Title A; Title B)". Each title is its own link; the parentheses and separators are plain
  text, outside the underline.
- Parentheses already wrapping a group are consumed and re-added once. A group inside a wider
  parenthetical ("(see [entry:…])") is not wrapped again (`wrap: false`).
- The worker now keeps the parentheses of "(entry N)", but leaves a prose citation ("In entry 2,
  you…") bare because it is a noun. Stored rows also hold bare tokens where "(entry N)" lost its
  parentheses, and the text cannot say which kind a bare token is. Position decides: after a
  preposition ("in", "from", "like", "as", …) or at the start of a sentence a bare group is a
  noun and stays bare ("In Morning walk, you…"); anywhere else it is wrapped. "and"/"or" between
  two bare groups carries the first group's form to the second ("like A and B showed").
- The detail screen and `plainEntryRefs` both render from these segments, so the screen, the
  cards and share text agree. Speech drops whole groups.
- Render-time only, so stored insights fix themselves without a backfill. Legacy "(entry N)"
  prose and date-only "(YYYY-MM-DD)" citations (GOO-1005) have no token and stay as written;
  the worker side of GOO-1010 owns turning those into tokens.

## Status

- **Created**: 2026-10-08 (records GOO-455 retroactively, with the GOO-1010 amendment)
- **Status**: Accepted
