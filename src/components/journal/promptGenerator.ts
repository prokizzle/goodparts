// Personalized journaling prompts woven from the user's own IFS parts and the
// people/places they've mentioned. Pure + deterministic so the journal card and
// the prompt-library screen show the same set, and the daily pick is stable.

export interface GeneratedPrompt {
  id: string;
  text: string;
  source: 'part' | 'person' | 'general';
}

export interface PromptPart {
  id: string;
  name?: string;
  roleCategory?: string;
}

export interface PromptPerson {
  id: string;
  name?: string;
}

// The onboarding "What brought you here?" taxonomy. promptGenerator is the single
// definitional owner of every focus symbol (FocusKey, FocusOption, FOCUS_OPTIONS,
// FOCUS_TEMPLATES) so the focus keys, labels, and templates stay cohesive in one
// import-free, fully-covered module. Downstream: onboardingProfile imports
// `type FocusKey` only; onboardingCopy re-exports FOCUS_OPTIONS for the UI.
export type FocusKey = 'stress' | 'relationships' | 'self' | 'habits';

export interface FocusOption {
  key: FocusKey;
  label: string;
}

export const FOCUS_OPTIONS: readonly FocusOption[] = [
  { key: 'stress', label: 'Stress & overwhelm' },
  { key: 'relationships', label: 'Relationships' },
  { key: 'self', label: 'Understanding myself' },
  { key: 'habits', label: 'Habits & patterns' },
];

const FOCUS_KEYS = new Set<string>(FOCUS_OPTIONS.map((o) => o.key));

/** Runtime guard for a FocusKey — validates persisted/external values (e.g. a
 * corrupt or stale AsyncStorage payload) before they gate seeding or reach the
 * backend. Non-strings and unknown keys are rejected. */
export function isFocusKey(value: unknown): value is FocusKey {
  return typeof value === 'string' && FOCUS_KEYS.has(value);
}

// Standalone, ready-to-use prompt strings per focus (NO name interpolation,
// unlike PART_TEMPLATES / PERSON_TEMPLATES). Record enforces exhaustiveness over
// FocusKey at compile time; each value is a non-empty readonly array.
export const FOCUS_TEMPLATES: Record<FocusKey, readonly string[]> = {
  stress: [
    'What is weighing on you most heavily right now?',
    'When did you last feel overwhelmed, and what tipped the balance?',
  ],
  relationships: [
    "Which relationship is asking for your attention right now?",
    'Who did you think about most today, and why?',
  ],
  self: [
    'What did you notice about yourself today?',
    'Where do you feel most like yourself lately?',
  ],
  habits: [
    'What pattern in your days do you keep bumping into?',
    'What is one small thing you keep meaning to change?',
  ],
};

/**
 * A transient onboarding seed for the first prompts, before any entry exists.
 * Kept structurally minimal (NOT typed as OnboardingProfile) so promptGenerator
 * never imports onboardingProfile — OnboardingProfile is a superset and is
 * assignable here, so callers pass the persisted profile object directly.
 */
export interface PromptSeed {
  firstPart: string | null;
  focus: FocusKey | null;
}

// Fallback / seed prompts so a brand-new user (no parts or mentions yet) still
// gets a meaningful nudge.
export const GENERAL_PROMPTS: readonly string[] = [
  "What's asking for your attention right now?",
  'What part of you wants to be heard today?',
  'Where did you feel most like yourself today?',
  'What felt unfinished when the day wound down?',
];

const PART_TEMPLATES: ReadonlyArray<(name: string) => string> = [
  (n) => `What is ${n} trying to protect you from?`,
  (n) => `When did ${n} show up recently, and what set it off?`,
  (n) => `If ${n} could speak, what would it say it needs?`,
];

const PERSON_TEMPLATES: ReadonlyArray<(name: string) => string> = [
  (n) => `What's alive in your relationship with ${n} right now?`,
  (n) => `When you think of ${n}, which part of you stirs?`,
];

/**
 * Build the prompt library from the user's parts + people. One prompt per part
 * and per person (rotating the template by index for variety), followed by the
 * general fallback prompts. Entries with blank names are skipped.
 *
 * `seed` is an OPTIONAL, NULLABLE onboarding fallback (both `undefined` and
 * `null` mean "no seed"). Real parts/people always win: seed prompts are emitted
 * ONLY when no named part and no named person yielded a prompt AND a seed with a
 * populated firstPart / focus is supplied. In that branch the order is firstPart
 * prompt, then focus prompts, then the general tail. GENERAL_PROMPTS is always
 * appended as the tail in every branch. The seed self-retires the moment real
 * parts (or serverPrompts, which win in pickCardPrompt) exist.
 */
export function generatePrompts(
  parts: readonly PromptPart[],
  people: readonly PromptPerson[],
  seed?: PromptSeed | null,
): GeneratedPrompt[] {
  const out: GeneratedPrompt[] = [];

  parts.forEach((p, i) => {
    const name = (p.name ?? '').trim();
    if (!name) return;
    const tpl = PART_TEMPLATES[i % PART_TEMPLATES.length];
    out.push({ id: `part:${p.id}`, text: tpl(name), source: 'part' });
  });

  people.forEach((m, i) => {
    const name = (m.name ?? '').trim();
    if (!name) return;
    const tpl = PERSON_TEMPLATES[i % PERSON_TEMPLATES.length];
    out.push({ id: `person:${m.id}`, text: tpl(name), source: 'person' });
  });

  // Onboarding seed fallback — only when the real parts→people templating above
  // produced nothing. firstPart reuses PART_TEMPLATES with name = the archetype
  // label; it is a prompt seed ONLY and never becomes a real IFS part. Seed ids
  // are distinct (`seed:part`, `seed:focus:<i>`) so they never clash with real
  // `part:<id>` / `person:<id>` / `general:<i>` ids.
  if (out.length === 0 && seed) {
    const firstPart = (seed.firstPart ?? '').trim();
    if (firstPart) {
      out.push({ id: 'seed:part', text: PART_TEMPLATES[0](firstPart), source: 'part' });
    }
    // Look the templates up defensively rather than indexing inline: a persisted
    // focus value that isn't a known key (external AsyncStorage corruption, or a
    // future rename leaving a stale value) would otherwise make the lookup
    // `undefined` and throw on `.forEach` during the journal render. Keeping
    // generatePrompts total (never throws on any input) matches pickPrompt's
    // tolerance and preserves onboardingProfile's "never throws" read contract.
    const focusTemplates = seed.focus ? FOCUS_TEMPLATES[seed.focus] : undefined;
    if (focusTemplates) {
      focusTemplates.forEach((text, i) => {
        out.push({ id: `seed:focus:${i}`, text, source: 'general' });
      });
    }
  }

  GENERAL_PROMPTS.forEach((text, i) => {
    out.push({ id: `general:${i}`, text, source: 'general' });
  });

  return out;
}

/**
 * Deterministic pick — `seed` (e.g. a day number) rotates the choice but stays
 * stable within the day. Tolerates an empty list and negative seeds.
 */
export function pickPrompt(
  prompts: readonly GeneratedPrompt[],
  seed: number,
): GeneratedPrompt | undefined {
  if (prompts.length === 0) return undefined;
  const idx = ((Math.trunc(seed) % prompts.length) + prompts.length) % prompts.length;
  return prompts[idx];
}

export interface PromptOption {
  /** The server-prompt id, or null for the local daily fallback (records as a
   *  plain entry). A server-prompt id is attached to the take so the server marks
   *  it answered + feeds it to analysis. */
  id: string | null;
  text: string;
}

/**
 * The ordered prompt options for the record card's swipe pager (GOO-316): the
 * record-answerable server prompts (callers pass them priority-ordered) followed
 * by the daily reflective fallback. The fallback is always included, so there is
 * at least one option, and options[0] is the top-ranked prompt shown by default.
 */
export function buildPromptOptions(
  serverPrompts: readonly { id: string; text: string }[],
  fallbackText: string,
): PromptOption[] {
  return [...serverPrompts.map((p) => ({ id: p.id, text: p.text })), { id: null, text: fallbackText }];
}

/**
 * Prompt `type` values a *recording* answers — `reflect` / `gap_fill` / `enrich`.
 * The record-hero card must surface ONLY these. `disambiguate` (merge duplicate
 * parts) and `rename` (GOO-296) prompts are acted on from the Parts screen, not
 * by recording an entry, so they must never reach the card. An ALLOWLIST (rather
 * than the old `!== 'disambiguate'` denylist) keeps any current or future
 * non-record-answerable type out even when its priority outranks a reflect prompt.
 */
export const RECORD_ANSWERABLE_PROMPT_TYPES = ['reflect', 'gap_fill', 'enrich'] as const;

const RECORD_ANSWERABLE_SET = new Set<string>(RECORD_ANSWERABLE_PROMPT_TYPES);

/**
 * Keep only the prompts a recording can answer (see
 * RECORD_ANSWERABLE_PROMPT_TYPES), preserving input order. Total — tolerates
 * unknown `type` values (dropped) and an empty list.
 */
export function filterRecordAnswerablePrompts<T extends { type: string }>(
  prompts: readonly T[],
): T[] {
  return prompts.filter((p) => RECORD_ANSWERABLE_SET.has(p.type));
}
