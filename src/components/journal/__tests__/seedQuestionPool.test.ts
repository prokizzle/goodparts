import { FIRST_PART_OPTIONS } from '../../onboarding/onboardingStepCopy';
import { FOCUS_OPTIONS } from '../promptGenerator';
import {
  ARCHETYPE_QUESTIONS,
  FOCUS_QUESTIONS,
  GENERAL_QUESTIONS,
  archetypeSlug,
} from '../seedQuestionPool';

const everyQuestion = [
  ...Object.values(ARCHETYPE_QUESTIONS).flat(),
  ...Object.values(FOCUS_QUESTIONS).flat(),
  ...GENERAL_QUESTIONS,
];

describe('the approved seed pool (GOO-1115)', () => {
  it('holds the 82 approved questions, none twice', () => {
    expect(everyQuestion).toHaveLength(82);
    expect(new Set(everyQuestion).size).toBe(82);
  });

  it('has 8 questions in every archetype and focus set, and 10 general ones', () => {
    Object.values(ARCHETYPE_QUESTIONS).forEach((set) => expect(set).toHaveLength(8));
    FOCUS_OPTIONS.forEach(({ key }) => expect(FOCUS_QUESTIONS[key]).toHaveLength(8));
    expect(GENERAL_QUESTIONS).toHaveLength(10);
  });

  // The archetype is an onboarding answer, never a part the app has found: no question names one.
  it('never names an archetype in a question', () => {
    const names = FIRST_PART_OPTIONS.map((o) => o.name.replace(/^The /, ''))
      .filter((name) => name !== 'Someone else')
      // The label and its last word: "Inner" and "People" are ordinary words a question may use.
      .flatMap((name) => [name, name.split(/[\s-]+/).at(-1)!]);
    expect(names).toEqual(expect.arrayContaining(['Inner Critic', 'Critic', 'Perfectionist', 'People-Pleaser', 'Pleaser', 'Withdrawer']));
    for (const question of everyQuestion) {
      for (const name of names) expect(question.toLowerCase()).not.toContain(name.toLowerCase());
    }
    expect(everyQuestion.some((q) => /\bpart\b/i.test(q))).toBe(false);
  });

  it('asks a question every time', () => {
    everyQuestion.forEach((question) => expect(question).toMatch(/\?$/));
  });
});

describe('archetypeSlug', () => {
  it("maps each onboarding archetype to its set, and Someone else or no answer to Someone else's", () => {
    expect(FIRST_PART_OPTIONS.map((o) => archetypeSlug(o.name === 'Someone else' ? null : o.name))).toEqual([
      'inner-critic',
      'perfectionist',
      'people-pleaser',
      'withdrawer',
      'someone-else',
    ]);
  });

  it('gives an unknown or blank label the Someone else set', () => {
    expect(archetypeSlug('The Planner')).toBe('someone-else');
    expect(archetypeSlug('   ')).toBe('someone-else');
    expect(archetypeSlug('  Inner Critic ')).toBe('inner-critic');
  });
});
