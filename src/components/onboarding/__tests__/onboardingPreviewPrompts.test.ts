import { localDayNumber } from '../../../utils/localDay';
import { pickPrompt, generatePrompts, type PromptSeed } from '../../journal/promptGenerator';
import { onboardingPreviewPrompts } from '../onboardingPreviewPrompts';

describe('onboardingPreviewPrompts', () => {
  const now = new Date(2026, 9, 4, 12).getTime();

  it("puts the same seeded daily question Home will choose for the local day first", () => {
    const seed: PromptSeed = { firstPart: 'The Perfectionist', focus: 'stress' };
    const expected = pickPrompt(generatePrompts([], [], seed), localDayNumber(now));
    const previews = onboardingPreviewPrompts(seed, now);

    expect(previews).toHaveLength(3);
    expect(previews[0]).toEqual({ id: expected?.id, text: expected?.text });
    expect(new Set(previews.map((q) => q.id)).size).toBe(previews.length);
  });

  it('shows starter prompts based on the onboarding answers', () => {
    const previews = onboardingPreviewPrompts({ firstPart: 'The Perfectionist', focus: 'stress' }, now);

    expect(previews.map((q) => q.text)).toEqual(expect.arrayContaining([
      'What is The Perfectionist trying to protect you from?',
      'What is weighing on you most heavily right now?',
    ]));
  });

  it('uses general daily questions when onboarding has no saved answer yet', () => {
    const seed: PromptSeed = { firstPart: null, focus: null };
    const expected = pickPrompt(generatePrompts([], [], seed), localDayNumber(now));

    expect(onboardingPreviewPrompts(seed, now)).toEqual(
      [expected, ...generatePrompts([], [], seed).filter((prompt) => prompt.id !== expected?.id).slice(0, 2)]
        .map((prompt) => ({ id: prompt?.id, text: prompt?.text })),
    );
  });

  it('keeps the first question stable during a local day', () => {
    const seed: PromptSeed = { firstPart: null, focus: 'relationships' };

    expect(onboardingPreviewPrompts(seed, now + 60_000)[0]).toEqual(onboardingPreviewPrompts(seed, now)[0]);
  });

  it('uses the current local day when no timestamp is supplied', () => {
    expect(onboardingPreviewPrompts({ firstPart: null, focus: 'self' })).toHaveLength(3);
  });
});
