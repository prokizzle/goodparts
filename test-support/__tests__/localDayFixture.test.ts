import { localDayNumber } from '../../src/hooks/useHomePromptOptions';
import { BASE_MS, DAY_MS, findDay, pinDay } from '../localDayFixture';

// localDayNumber lives beside the options hook, whose imports reach native storage and a store
// that pulls in supabase-js and Firebase. Nothing here reads either.
jest.mock('../../src/store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../src/services/onboardingProfile', () => ({}));
jest.mock('../../src/services/seedQuestionHistory', () => ({}));

afterEach(() => {
  jest.restoreAllMocks();
});

it('finds the first day from the base that fits', () => {
  const first = localDayNumber(BASE_MS);

  expect(findDay((d) => d >= first + 2)).toEqual({ now: BASE_MS + 2 * DAY_MS, day: first + 2 });
});

it('pins the clock to that day', () => {
  const first = localDayNumber(BASE_MS);

  expect(pinDay((d) => d === first + 1)).toBe(first + 1);
  expect(Date.now()).toBe(BASE_MS + DAY_MS);
});

it('fails loudly when no day in range fits', () => {
  expect(() => findDay(() => false)).toThrow('No day in range fits the fixture');
});
