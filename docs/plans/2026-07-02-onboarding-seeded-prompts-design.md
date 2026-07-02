# Onboarding-seeded personalized prompts

**Date:** 2026-07-02
**Status:** Design approved, ready for implementation

## Problem

Journaling prompts only personalize *after* the user has recorded and the
backend has analyzed at least one entry. Prompts come from two sources:

- **Backend** — the worker's `suggest-prompts` post-enrichment stage writes
  ranked `serverPrompts` rows (`loadPrompts()` reads them). Runs only after an
  entry reaches `enriched`.
- **Client** — `generatePrompts(parts, people)` templates prompts from the
  user's IFS parts and mentioned people (also entry-derived).

A brand-new user with zero entries therefore sees only the four generic
`GENERAL_PROMPTS`. Meanwhile onboarding **already asks** a real question —
step 4, "Who shows up for you most often?" (`FIRST_PART_OPTIONS`) — but the
selection is local state, discarded on continue. The signal exists; it's thrown
away.

## Goal

Personalize the very first prompts from onboarding answers, before any entry
exists — without polluting the parts catalog or blocking onboarding.

## Approach — Hybrid

1. **Client templating (instant):** onboarding answers synthesize prompts
   on-device the moment onboarding ends. Deterministic, offline, no latency.
2. **Backend seed (richer, background):** a fire-and-forget RPC generates
   tailored `serverPrompts` via the LLM; they swap in automatically when ready.

The existing `pickCardPrompt` precedence (`serverPrompts[0]` wins over the local
fallback) handles the swap with **zero** client reconciliation.

## Data model

Capture two onboarding answers into a new local `onboardingProfile`
(AsyncStorage, sibling of `onboardingState`):

- `firstPart` — the step-4 archetype (wire the existing discarded selection).
- `focus` — a new one-tap question ("What brought you here?": Stress /
  Relationships / Self-understanding / Habits…).

**Seed, don't pollute.** The `firstPart` answer does **not** create a real IFS
part — it is a *transient prompt seed* only. The Parts tab and analysis keep
showing real, entry-confirmed parts. The seed retires naturally once real
`parts` / `serverPrompts` exist.

## Client components

- **New `src/services/onboardingProfile.ts`** (coverage-gated, AsyncStorage,
  default-safe reads):
  - `OnboardingProfile = { firstPart: string | null; focus: FocusKey | null; seededAt: number | null }`
  - `getOnboardingProfile()` / `saveOnboardingProfile(p)`
  - `FOCUS_OPTIONS` (key + label) for the new question.
- **`onboardingCopy.ts`** — add `FOCUS_OPTIONS` + step copy.
- **Onboarding flow (`app/onboarding.tsx` + steps):**
  - Insert a focus-question step reusing `OnboardingFirstPart`'s card/radio
    pattern (small shared `OnboardingChoice` or sibling component).
  - `OnboardingFirstPart`: `onComplete()` → `onComplete(selectedKey)`.
  - Persist both answers via `saveOnboardingProfile` at completion (single
    write, before `markOnboardingComplete`).
- **`promptGenerator.ts`** (pure, 100% covered):
  - Add `FOCUS_TEMPLATES: Record<FocusKey, readonly string[]>`.
  - `generatePrompts(parts, people, seed?)`: unchanged when real parts/people
    exist; when both empty **and** `seed` present, emit archetype prompts (via
    `PART_TEMPLATES`, name = archetype label) + focus prompts, then the
    `GENERAL_PROMPTS` tail.
- **Journal card wiring** — pass the seed-derived prompts into the existing
  `pickCardPrompt`. No new precedence logic.

No changes to the Parts tab, analysis, or `journalStore` schema — the seed lives
entirely in the prompt layer.

## Backend (`feeling-mindful-supabase`, separate repo)

- New `seed_prompts(p_first_part text, p_focus text)` RPC → enqueues/handles a
  seed job that reuses the `suggest-prompts` stage's model + `llm_calls` cost
  logging, writing tailored `serverPrompts` rows for the user.
- **Idempotency:** a `seeded` flag / unique seed key on the user row so a retry
  can't double-insert.

## Triggering (client)

- On the first authenticated launch after onboarding, fire-and-forget
  `seedPrompts(profile)` **once**; set `onboardingProfile.seededAt` on success
  so it never re-fires.
- Skip if the user already has entries (returning user).
- Supabase path only (`USE_SUPABASE`); Firebase path relies on client
  templating.

## Error handling

The seed is best-effort. A failed or slow RPC never blocks onboarding or the
journal card, because client templating already filled the prompts. Log to
Sentry (`flow: 'seedPrompts'`), no user-facing error. On backend failure the
user simply keeps client-templated prompts until a real entry is analyzed.

## Testing

- `onboardingProfile.ts`, `promptGenerator.ts` seed logic, `FOCUS_TEMPLATES`
  selection → 100% unit coverage (pure / AsyncStorage-mocked).
- Onboarding `.tsx` steps — not unit-tested (per convention); device-verify the
  new step.
- Worker: unit test the `seed_prompts` handler + idempotency in the supabase
  repo's jest.

## Rollout

Client templating ships first — self-contained, no backend dependency, immediate
value even before the worker RPC lands. The backend seed follows as an additive
enhancement.
