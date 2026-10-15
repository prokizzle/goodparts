import { localDayNumber } from '../../../utils/localDay';
import { generatePrompts, type PromptSeed } from '../../journal/promptGenerator';
import { selectHomePromptOptions, findPromptOption } from '../../journal/homePromptOptions';
import { starterQuestions } from '../../journal/seedRotation';
import { onboardingPreviewPrompts } from '../onboardingPreviewPrompts';

describe('onboardingPreviewPrompts', () => {
  const now = new Date(2026, 9, 4, 12).getTime();

  it('shows the three starter questions for the answers and the local day, by id and text', () => {
    const seed: PromptSeed = { firstPart: 'The Perfectionist', focus: 'stress' };
    const expected = starterQuestions(generatePrompts([], [], seed), localDayNumber(now)).map(({ id, text }) => ({ id, text }));

    expect(onboardingPreviewPrompts(seed, now)).toEqual(expected);
    expect(expected.map((q) => q.id)).toEqual([
      expect.stringMatching(/^seed:arch:perfectionist:/),
      expect.stringMatching(/^seed:focus:stress:/),
      expect.stringMatching(/^general:/),
    ]);
  });

  // Card 1 is labelled TODAY'S QUESTION, so it has to be what Home shows that day.
  it("puts the question Home shows on the first day first", () => {
    for (const seed of [
      { firstPart: 'Inner Critic', focus: 'habits' as const },
      { firstPart: null, focus: 'stress' as const },
    ]) {
      const homeDaily = findPromptOption(
        selectHomePromptOptions({
          serverPrompts: [],
          generated: generatePrompts([], [], seed),
          localDay: localDayNumber(now),
          firstSession: null,
          answeredToday: [],
        }),
        'daily',
      );
      expect(onboardingPreviewPrompts(seed, now)[0].text).toBe(homeDaily?.text);
    }
  });

  it('keeps the cards stable during a local day', () => {
    const seed: PromptSeed = { firstPart: null, focus: 'relationships' };
    expect(onboardingPreviewPrompts(seed, now + 60_000)).toEqual(onboardingPreviewPrompts(seed, now));
  });

  it('uses the current local day when no timestamp is supplied', () => {
    expect(onboardingPreviewPrompts({ firstPart: null, focus: 'self' })).toHaveLength(3);
  });
});
