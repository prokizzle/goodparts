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
  (n) => `When did ${n} show up recently — and what set it off?`,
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
 */
export function generatePrompts(
  parts: readonly PromptPart[],
  people: readonly PromptPerson[],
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

/**
 * Text for the journal card: the top-ranked server prompt (callers pass them
 * priority-ordered) wins over the daily reflective fallback. The server prompt
 * set is regenerated each entry, so an answered (gap-filled) one drops off on its
 * own — no client-side answer tracking needed.
 */
export function pickCardPrompt(
  serverPrompts: readonly { text: string }[],
  fallbackText: string,
): string {
  return serverPrompts[0]?.text ?? fallbackText;
}
