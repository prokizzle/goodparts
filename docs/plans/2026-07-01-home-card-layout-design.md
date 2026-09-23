# Home/Today screen — merge Prompt into the Record card

**Date:** 2026-07-01 · **Status:** Superseded by docs/superpowers/specs/2026-09-23-home-tab-redo-design.md

## Why
The three home cards (record, prompt, brief) grew apart from their behavior.
Prompt-driven recording made the prompt *drive* recording (tap prompt → attaches
its id + records), yet the prompt sat as a slim row **below** a ~280px record
hero. Record took ~half the screen with a generic "Speak freely / I'll listen"
title. The prompt and record read as two things when they're now one intent.

## Decision
**Merge the prompt into the record card.** The gentle prompt becomes the card's
context; a compact mic records against it. Ordering: merged card → brief → entries.

### Merged card (idle)
- Eyebrow: `A GENTLE PROMPT` (server prompt) / `WHAT'S HERE RIGHT NOW?` (fallback).
- Headline = the prompt text (replaces the generic 2-line title).
- Compact mic (96→64px). Tap → records the shown prompt (attaches id when server).
- `or just speak freely →` — only when a server prompt is shown; records a free
  (prompt-less) entry. Hidden for the fallback (nothing to opt out of).
- Drop the "type support coming soon" hint.
- Recording state: existing live-transcript UI + a slim prompt line ("answering").

Server vs fallback keyed off `cardPrompt.id` (from `pickCardPrompt`, already `{text,id}`).

### Ordering
TopBar · Greeting · In-flight list · **Prompt+Record** · Today's brief (if insight) · Entries.

### Footprint
~350px (record ~280 + prompt row ~72) → ~190px merged.

## Scope
- `RecordHeroIdle` restructure; `RecordHeroCard` gains `promptText`/`isServerPrompt`/`onRecordFree`;
  `RecordHeroRecording` gains optional `promptText`.
- `journal.tsx`: drop the standalone `ThreadPromptCard`, wire prompt + both handlers.
- Delete `ThreadPromptCard` (now unused).
- No store/data changes — `pickCardPrompt`, `activePromptIdRef`, `onRecordPrompt`, `onRecord` already exist.
