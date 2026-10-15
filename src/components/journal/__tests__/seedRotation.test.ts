import { generatePrompts, type FocusKey, type GeneratedPrompt, type PromptSeed } from '../promptGenerator';
import { GENERAL_QUESTIONS } from '../seedQuestionPool';
import {
  EMPTY_SEED_HISTORY,
  pickSeedDaily,
  seedSourceOf,
  starterQuestions,
  type SeedHistory,
  type SeedSource,
} from '../seedRotation';

const DAYS = Array.from({ length: 120 }, (_, i) => 20700 + i);
const FIRST_PARTS = ['Inner Critic', 'The Perfectionist', 'The People-Pleaser', 'The Withdrawer', null];
const FOCI: (FocusKey | null)[] = ['stress', 'relationships', 'self', 'habits', null];
/** Every way through onboarding's two questions. Someone else with no focus reads as no answer. */
const ALL_SEEDS: PromptSeed[] = FIRST_PARTS.flatMap((firstPart) => FOCI.map((focus) => ({ firstPart, focus })));
const BIGGER_THAN_THE_MOMENT = 'Which of your reactions this week felt bigger than the moment?';

const poolFor = (seed: PromptSeed | null) => generatePrompts([], [], seed);
const indexOf = (id: string) => Number(id.slice(id.lastIndexOf(':') + 1));

describe('seedSourceOf', () => {
  it('names the set an id belongs to, or null for any other prompt', () => {
    expect(seedSourceOf('seed:arch:withdrawer:3')).toBe('archetype');
    expect(seedSourceOf('seed:focus:habits:7')).toBe('focus');
    expect(seedSourceOf('general:9')).toBe('general');
    expect(seedSourceOf('part:p1')).toBeNull();
    expect(seedSourceOf('person:m1')).toBeNull();
  });
});

describe('starterQuestions', () => {
  it('fills the slots from the archetype, focus and general sets, each from its first 4', () => {
    for (const day of DAYS) {
      const [first, second, third] = starterQuestions(poolFor({ firstPart: 'The Perfectionist', focus: 'habits' }), day);
      expect(first.id).toMatch(/^seed:arch:perfectionist:[0-3]$/);
      expect(second.id).toMatch(/^seed:focus:habits:[0-3]$/);
      expect(third.id).toMatch(/^general:[0-3]$/);
    }
  });

  it('takes the second slot from the general set too when there is no focus, never the same question twice', () => {
    for (const day of DAYS) {
      const cards = starterQuestions(poolFor({ firstPart: 'The Withdrawer', focus: null }), day);
      expect(cards.map((c) => c.id)).toEqual([
        expect.stringMatching(/^seed:arch:withdrawer:[0-3]$/),
        expect.stringMatching(/^general:[0-3]$/),
        expect.stringMatching(/^general:[0-3]$/),
      ]);
      expect(new Set(cards.map((c) => c.id)).size).toBe(3);
    }
  });

  it('fills every slot from the general set when there are no answers', () => {
    for (const day of DAYS) {
      const cards = starterQuestions(poolFor(null), day);
      expect(cards).toHaveLength(3);
      expect(new Set(cards.map((c) => c.id)).size).toBe(3);
      cards.forEach((c) => expect(c.id).toMatch(/^general:[0-3]$/));
    }
  });

  it('is empty for an empty pool', () => {
    expect(starterQuestions([], 20700)).toEqual([]);
  });

  it('gives a different set of cards for different answers, on every day', () => {
    for (const day of DAYS) {
      const seen = new Set<string>();
      for (const seed of ALL_SEEDS) {
        const texts = starterQuestions(poolFor(seed), day).map((c) => c.text);
        expect(texts).toHaveLength(3);
        seen.add(texts.join('\n'));
      }
      expect(seen.size).toBe(ALL_SEEDS.length);
    }
  });

  it('never puts the "bigger than the moment" question on the first screen', () => {
    expect(GENERAL_QUESTIONS).toContain(BIGGER_THAN_THE_MOMENT);
    for (const day of DAYS) {
      for (const seed of ALL_SEEDS) {
        expect(starterQuestions(poolFor(seed), day).map((c) => c.text)).not.toContain(BIGGER_THAN_THE_MOMENT);
      }
    }
  });

  it('is the same all day and moves between days', () => {
    const pool = poolFor({ firstPart: 'Inner Critic', focus: 'self' });
    expect(starterQuestions(pool, 20710.9)).toEqual(starterQuestions(pool, 20710));
    const firsts = new Set(DAYS.map((day) => starterQuestions(pool, day)[0].id));
    expect(firsts.size).toBeGreaterThan(1);
  });
});

/** The picks of `days` consecutive days from an empty history, with the history after each. */
function run(pool: GeneratedPrompt[], days: readonly number[], start: SeedHistory = EMPTY_SEED_HISTORY) {
  let history = start;
  return days.map((day) => {
    const picked = pickSeedDaily(pool, day, history)!;
    history = picked.history;
    return { day, prompt: picked.prompt, history };
  });
}

describe('pickSeedDaily', () => {
  const seed: PromptSeed = { firstPart: 'The People-Pleaser', focus: 'relationships' };
  const pool = poolFor(seed);

  it('applies only while the pool holds the onboarding seed', () => {
    expect(pickSeedDaily(poolFor(null), 20700, EMPTY_SEED_HISTORY)).toBeNull();
    expect(pickSeedDaily(generatePrompts([{ id: 'p1', name: 'the Planner' }], [], seed), 20700, EMPTY_SEED_HISTORY)).toBeNull();
  });

  it("opens on onboarding's first card, the day's archetype question", () => {
    for (const day of DAYS) {
      expect(pickSeedDaily(pool, day, EMPTY_SEED_HISTORY)!.prompt).toEqual(starterQuestions(pool, day)[0]);
    }
  });

  it('keeps the day’s question all day, though it is already marked shown', () => {
    const first = pickSeedDaily(pool, 20700, EMPTY_SEED_HISTORY)!;
    const again = pickSeedDaily(pool, 20700, first.history)!;
    expect(again.prompt).toBe(first.prompt);
    // Unchanged, so a caller that saves on change saves nothing.
    expect(again.history).toBe(first.history);
  });

  it('rotates the set by day: archetype, focus, general', () => {
    const picks = run(pool, DAYS);
    const sources = picks.slice(1).map((p) => seedSourceOf(p.prompt.id));
    const order: SeedSource[] = ['archetype', 'focus', 'general'];
    picks.slice(1).forEach((p, i) => expect(sources[i]).toBe(order[((p.day % 3) + 3) % 3]));
  });

  it('rotates between the archetype and general sets when there is no focus', () => {
    const picks = run(poolFor({ firstPart: 'The Withdrawer', focus: null }), DAYS).slice(1);
    picks.forEach((p) => expect(seedSourceOf(p.prompt.id)).toBe(p.day % 2 === 0 ? 'archetype' : 'general'));
  });

  it('shows every question of a set before it repeats one', () => {
    const picks = run(pool, Array.from({ length: 300 }, (_, i) => 20700 + i));
    for (const source of ['archetype', 'focus', 'general'] as const) {
      const ids = picks.map((p) => p.prompt.id).filter((id) => seedSourceOf(id) === source);
      const size = pool.filter((p) => seedSourceOf(p.id) === source).length;
      expect(ids.length).toBeGreaterThan(2 * size);
      // The first day's card counts as the archetype set's first showing.
      for (let start = 0; start + size <= ids.length; start += size) {
        expect(new Set(ids.slice(start, start + size)).size).toBe(size);
      }
    }
  });

  it('starts the set over once all of it has been shown', () => {
    const general = pool.filter((p) => seedSourceOf(p.id) === 'general').map((p) => p.id);
    const allShown: SeedHistory = { shown: { archetype: [], focus: [], general }, today: { day: 1, id: 'general:0' } };
    const day = DAYS.find((d) => d % 3 === 2)!;
    const picked = pickSeedDaily(pool, day, allShown)!;
    expect(seedSourceOf(picked.prompt.id)).toBe('general');
    expect(picked.history.shown.general).toEqual([picked.prompt.id]);
  });

  it('records the pick in its set and as the day’s question', () => {
    const picked = pickSeedDaily(pool, 20700, EMPTY_SEED_HISTORY)!;
    expect(picked.history).toEqual({
      shown: { archetype: [picked.prompt.id], focus: [], general: [] },
      today: { day: 20700, id: picked.prompt.id },
    });
  });

  it("picks again when the day's question left the pool (another account's answers)", () => {
    const other = poolFor({ firstPart: 'Inner Critic', focus: 'stress' });
    const first = pickSeedDaily(pool, 20700, EMPTY_SEED_HISTORY)!;
    const picked = pickSeedDaily(other, 20700, first.history)!;
    expect(picked.prompt.id).toMatch(/^seed:arch:inner-critic:/);
  });

  it('draws the archetype set from its whole pool after the first day, not only the openers', () => {
    const later = run(pool, Array.from({ length: 90 }, (_, i) => 20700 + i))
      .slice(1)
      .filter((p) => seedSourceOf(p.prompt.id) === 'archetype');
    expect(later.some((p) => indexOf(p.prompt.id) >= 4)).toBe(true);
  });
});
