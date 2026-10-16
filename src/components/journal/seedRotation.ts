// How the onboarding seed questions are offered (GOO-1115): onboarding's three starter cards, and
// Home's daily question until the first part or person is named. Pure, so onboarding and Home
// compute the same first card, and the history the daily question needs is the caller's to keep.

import { pickPrompt, type GeneratedPrompt } from './promptGenerator';
import { OPENER_COUNT } from './seedQuestionPool';

/** The set a seed or general question comes from. */
export type SeedSource = 'archetype' | 'focus' | 'general';

/** The order Home's daily question takes the sets in, one a day. */
const SOURCE_ORDER: readonly SeedSource[] = ['archetype', 'focus', 'general'];

const SOURCE_PREFIX: Record<SeedSource, string> = {
  archetype: 'seed:arch:',
  focus: 'seed:focus:',
  general: 'general:',
};

/**
 * The seed questions Home has shown, kept on the device (services/seedQuestionHistory). Ids only,
 * never text, so an old history still reads after a question's wording is approved again.
 */
export interface SeedHistory {
  /** Each set's questions shown since the set last started over. */
  shown: Readonly<Record<SeedSource, readonly string[]>>;
  /** The day's question. It is already in `shown`, so without this it would move after a relaunch. */
  today: { day: number; id: string } | null;
}

export const EMPTY_SEED_HISTORY: SeedHistory = { shown: { archetype: [], focus: [], general: [] }, today: null };

/** The set an id belongs to, or null for a prompt about a part or person. */
export function seedSourceOf(id: string): SeedSource | null {
  return SOURCE_ORDER.find((source) => id.startsWith(SOURCE_PREFIX[source])) ?? null;
}

const inSource = (pool: readonly GeneratedPrompt[], source: SeedSource) =>
  pool.filter((p) => seedSourceOf(p.id) === source);

/** A set's gentle openers: its first OPENER_COUNT questions, by the index ending the id. */
const openers = (pool: readonly GeneratedPrompt[], source: SeedSource) =>
  inSource(pool, source).filter((p) => Number(p.id.slice(p.id.lastIndexOf(':') + 1)) < OPENER_COUNT);

/**
 * Onboarding's three starter cards for `day`: one from the archetype set, one from the focus set
 * and one from the general set (the general set fills a slot whose set is not in the pool), each from its set's first
 * 4 and picked like the daily question (pickPrompt), so the cards hold all day and change by day.
 * Never `slice(0, 3)`: that put two archetype-free generic questions under every answer. The first
 * card is TODAY'S QUESTION, which Home shows on the first day (pickSeedDaily).
 */
export function starterQuestions(pool: readonly GeneratedPrompt[], day: number): GeneratedPrompt[] {
  const general = openers(pool, 'general');
  const cards: GeneratedPrompt[] = [];
  for (const source of ['archetype', 'focus', 'general'] as const) {
    // A set the answers left out (no focus) gives its slot to the general set.
    const set = openers(pool, source);
    const card = pickPrompt((set.length > 0 ? set : general).filter((p) => !cards.includes(p)), day);
    if (card) cards.push(card);
  }
  return cards;
}

/** `history` with `prompt` recorded as the day's question in its set, once: a pin held for days
 *  is recorded again each day. */
function record(history: SeedHistory, source: SeedSource, shown: readonly string[], prompt: GeneratedPrompt, day: number): SeedHistory {
  return {
    shown: { ...history.shown, [source]: shown.includes(prompt.id) ? shown : [...shown, prompt.id] },
    today: { day, id: prompt.id },
  };
}

/** The first daily pick is the same archetype question onboarding showed first. */
function pickFirstDailySeed(pool: readonly GeneratedPrompt[], day: number, history: SeedHistory) {
  const [prompt] = starterQuestions(pool, day);
  return { prompt, history: record(history, 'archetype', history.shown.archetype, prompt, day) };
}

/** Pick from today's set, then restart its history only after every question was shown. */
function pickNextDailySeed(pool: readonly GeneratedPrompt[], day: number, history: SeedHistory) {
  const sources = SOURCE_ORDER.filter((source) => inSource(pool, source).length > 0);
  const source = sources[((day % sources.length) + sources.length) % sources.length];
  const set = inSource(pool, source);
  const unseen = set.filter((p) => !history.shown[source].includes(p.id));
  const startsOver = unseen.length === 0;
  const prompt = pickPrompt(startsOver ? set : unseen, day)!;
  return { prompt, history: record(history, source, startsOver ? [] : history.shown[source], prompt, day) };
}

/**
 * Home's daily question while the pool still holds the onboarding seed, with the history that
 * records it. Null otherwise (no seed, or real parts and people have replaced it), and the caller
 * picks as before.
 *
 * - The day's question holds all day, even after a relaunch (`today`).
 * - On the first day, with nothing shown yet, it is onboarding's first card.
 * - After that the set turns by day, archetype, focus, general (archetype and general with no
 *   focus), and the question is the lowest-ranked one of that set not yet shown. Once a whole set
 *   has been shown, it starts over.
 *
 * `pinned`, the starter question chosen in onboarding, wins while it is given, and is recorded like
 * any other day's question: in its set, so it does not come back before the set runs out, and as
 * the day's question, so it holds the rest of the day the first take spends it, and the next day
 * rotates rather than opening on a starter card.
 *
 * The history comes back unchanged (the same object) when there is nothing new to record.
 */
export function pickSeedDaily(
  pool: readonly GeneratedPrompt[],
  localDay: number,
  history: SeedHistory,
  pinned?: GeneratedPrompt,
): { prompt: GeneratedPrompt; history: SeedHistory } | null {
  if (inSource(pool, 'archetype').length === 0) return null;
  const day = Math.trunc(localDay);
  const held = history.today?.day === day ? pool.find((p) => p.id === history.today?.id) : undefined;
  if (pinned) {
    const source = seedSourceOf(pinned.id);
    if (held === pinned || !source) return { prompt: pinned, history };
    return { prompt: pinned, history: record(history, source, history.shown[source], pinned, day) };
  }
  if (held) return { prompt: held, history };

  if (history.today === null) {
    return pickFirstDailySeed(pool, day, history);
  }

  return pickNextDailySeed(pool, day, history);
}
