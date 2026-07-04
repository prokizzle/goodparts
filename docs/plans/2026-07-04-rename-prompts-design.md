# Rename Prompts — Design (GOO-296)

**Date:** 2026-07-04
**Issue:** GOO-296 — Rename prompts: rename-candidate detection + rename-on-answer
**Repos:** `feeling-mindful-supabase` (Postgres + worker), `goodparts` (Expo/RN app)

## Problem

Parts sometimes land with generic/weak names — role-suffix-only (`(MANAGER)`), placeholder (`Part 1`), or a vague canonical word — because the worker names them from a single detection. There is no loop that notices a weak name and invites the user to give the part a better one. GOO-296 adds that loop, reusing the existing prompt infrastructure and the shipped `rename_part` RPC.

## Grounding (verified against code)

- `prompt_type` enum **already includes `'rename'`** (`supabase/migrations/20260627000001_prompt_loop.sql:6`) — but no stage emits it.
- `prompts` table has `type, text, target_kind, target_id, payload jsonb, status, priority` — a `rename` prompt is `target_kind='part'`, `target_id=part.id`, `payload={suggestedName,...}`.
- **Detection template:** `worker/src/stages/detect-duplicates.ts` — structural score → LLM confidence gate → `delete open <type>` then `insert`, capped (`MAX_PROMPTS_WRITTEN=5`, `LLM_CONFIDENCE_THRESHOLD=0.55`). Emits at `POST_ENRICHMENT_STAGES` after `suggestPromptsStage`.
- **Answer is client-applied, not worker-applied.** `resolve_prompt` (`20260703000002_resolve_prompt.sql`) is a **pure status transition** (`answered`/`dismissed`); it does NOT mutate part data. The rename is a separate `rename_part(p_part_id, p_name)` call. This mirrors the shipped disambiguate→merge flow.
- **Client template:** `app/settings/parts.tsx` `DuplicateRow` (reads `mergeParts` + `resolvePrompt`, `payload.suggestedName`, decouples apply from prompt retirement). `app/settings/part/[id].tsx` `onRename` already handles `rename_part` **collision → merge** — reuse it.
- **Latent bug:** `app/(tabs)/journal.tsx:88` filters `serverPrompts` by a **denylist** (`p.type !== 'disambiguate'`). A `rename` prompt is NOT answerable by recording a journal entry, but a denylist would leak it into the record hero (`pickCardPrompt` takes `serverPrompts[0]` by priority). Must become an **allowlist** of record-answerable types.
- `ServerPrompt.type` is bare `string`; `payload` typed only as `DisambiguatePayload`; `model.ts` has no prompt model. `'rename'` needs to become a first-class client type.

## Decision: hybrid detector (structural gate + LLM name)

A cheap deterministic gate selects candidates; an LLM produces the suggested name **only** for gated candidates. Bounds LLM cost to real candidates and satisfies both "role-suffix-only / Part N" (structural) and "a description implies a better name" (LLM).

## Components (decompose into 3 sub-issues → 3 PRs)

### A. Backend — rename-candidate detection stage
`worker/src/stages/detect-rename-candidates.ts`, added to `POST_ENRICHMENT_STAGES` after `suggestPromptsStage`. Mirrors `detect-duplicates.ts`.

1. **Structural gate** over the user's parts:
   - name is role-suffix-only after strip → canonicalizes empty, OR
   - `/^part\s*\d+$/i`, OR
   - canonical ∈ generic stoplist (`part, voice, feeling, thing, it, self, unknown, protector, exile, firefighter, manager`).
2. **LLM pass** for gated candidates (cap the count; reuse `config.models.analyze`, `json:true`, low temp): given the part's `description` + recent `entry_parts` quotes → `{ suggestedName, confidence, reason }`.
3. **Keep** if `confidence ≥ threshold`, `canonicalize_part_name(suggestedName)` is non-empty and differs from the current canonical, and does not collide with another existing owned part's canonical (skip — a rename onto a collision should go through merge, not a rename prompt).
4. **Emit** (in a tx): `delete` open `rename` prompts for the user, then `insert` `type='rename', target_kind='part', target_id=part.id, text, payload={suggestedName,confidence,reason}, priority=4`. Cap `MAX_PROMPTS_WRITTEN`.
5. **Tests:** vitest — gate matches/rejects, LLM keep/drop by threshold, collision skip, insert shape, cap.

### B. Client — rename suggestion surface
`app/settings/parts.tsx`: a `RenameSuggestionRow` mirroring `DuplicateRow`, over `serverPrompts` where `type==='rename'` and the target part still exists (soft-ref self-heal). Shows `current → suggestedName`; **Rename** → `renamePart(partId, suggestedName)` then `resolvePrompt(id,'answered')`; on `collision` reuse the `part/[id].tsx` collision→merge alert; **Dismiss** → `resolvePrompt(id,'dismissed')`. Make `'rename'` first-class: widen `ServerPrompt.type` to a union and `payload` to a `RenamePayload | DisambiguatePayload`.

### C. Client — fix the denylist → allowlist bug
`app/(tabs)/journal.tsx:88`: `serverPrompts.filter(p => p.type !== 'disambiguate')` → allowlist `p => p.type === 'gap_fill' || p.type === 'enrich' || p.type === 'reflect'`. Small, independently valuable, prevents the rename (and any future non-record-answerable) prompt from hijacking the record hero. Ship first. Test `pickCardPrompt` input filtering.

## Priority / ordering

C (safe, no dependency) → A (the detector, its own eval) → B (needs A to have prompts to render). C ships today; A and B are their own PRs.

## Out of scope (YAGNI)

- No worker-driven mutation stage (contradicts the shipped client-applied precedent).
- No new payload for person renames (parts only).
- No auto-rename — always user-confirmed via a prompt.
