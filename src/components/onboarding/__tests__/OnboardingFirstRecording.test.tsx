import { fireEvent, render, screen } from '@testing-library/react-native';

import { OnboardingFirstRecording } from '../OnboardingFirstRecording';
import { IMPORT_COPY } from '../../journalImport/journalImportCopy';
import { onboardingPreviewPrompts } from '../onboardingPreviewPrompts';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});

const props = { firstPart: null, focus: null, onStartFirstPrompt: jest.fn(), onExploreFirst: jest.fn() };

describe('OnboardingFirstRecording: a way in without a microphone (GOO-621, GOO-784)', () => {
  it('offers Bring in past writing, which opens the import', async () => {
    const onImportPast = jest.fn();
    await render(<OnboardingFirstRecording {...props} onImportPast={onImportPast} />);
    const action = screen.getByRole('button', { name: IMPORT_COPY.title });
    expect(action.props.accessibilityHint).toBe(IMPORT_COPY.entryHint);
    await fireEvent.press(action);
    expect(onImportPast).toHaveBeenCalledTimes(1);
  });

  it('leaves it out where import is unavailable', async () => {
    await render(<OnboardingFirstRecording {...props} />);
    expect(screen.queryByRole('button', { name: IMPORT_COPY.title })).toBeNull();
    expect(screen.getByRole('button', { name: 'Explore the journal first' })).toBeTruthy();
  });
});

// Any of the three cards can be chosen, so the explanation names the picked one (2026-10-15).
describe('OnboardingFirstRecording: explanation', () => {
  it('starts from the question the user picked', async () => {
    await render(<OnboardingFirstRecording {...props} />);
    expect(screen.getByText(/^Start with the question you picked and talk in your own words\. When you stop, GoodParts transcribes/)).toBeTruthy();
    expect(screen.queryByText(/Start with today's question/)).toBeNull();
  });
});

// GOO-1109: the three questions are a choice, and the CTA starts the chosen one.
describe('OnboardingFirstRecording: choosing the first question (GOO-1109)', () => {
  const seed = { firstPart: 'The Perfectionist', focus: 'stress' as const };
  const radios = () => screen.getAllByRole('radio');

  it("selects today's question by default and starts it", async () => {
    const onStartFirstPrompt = jest.fn();
    const questions = onboardingPreviewPrompts(seed);
    await render(<OnboardingFirstRecording {...props} {...seed} onStartFirstPrompt={onStartFirstPrompt} />);

    expect(radios()).toHaveLength(3);
    expect(radios().map((r) => r.props.accessibilityState)).toEqual([
      { checked: true }, { checked: false }, { checked: false },
    ]);
    await fireEvent.press(screen.getByRole('button', { name: 'Start with this question' }));
    expect(onStartFirstPrompt).toHaveBeenCalledWith(questions[0].id);
  });

  // Copilot on #1048: the list was rebuilt from the clock on every render, so a step left open
  // across local midnight reordered it under the user and the CTA started another question.
  it('keeps the questions it opened with across local midnight, and starts the one tapped', async () => {
    const DAY_MS = 86_400_000;
    // A noon whose next day's second question differs, so the reorder is observable.
    let now = Date.UTC(2026, 0, 1, 12);
    for (let i = 0; i < 400 && onboardingPreviewPrompts(seed, now)[1].id === onboardingPreviewPrompts(seed, now + DAY_MS)[1].id; i += 1) {
      now += DAY_MS;
    }
    const before = onboardingPreviewPrompts(seed, now);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    const onStartFirstPrompt = jest.fn();
    await render(<OnboardingFirstRecording {...props} {...seed} onStartFirstPrompt={onStartFirstPrompt} />);

    clock.mockReturnValue(now + DAY_MS);
    await fireEvent.press(radios()[1]);

    expect(radios().map((r) => r.props.accessibilityState.checked)).toEqual([false, true, false]);
    expect(screen.getByText(before[1].text)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Start with this question' }));
    expect(onStartFirstPrompt).toHaveBeenCalledWith(before[1].id);
    clock.mockRestore();
  });

  it('selects a tapped question, and the CTA starts that one', async () => {
    const onStartFirstPrompt = jest.fn();
    const questions = onboardingPreviewPrompts(seed);
    await render(<OnboardingFirstRecording {...props} {...seed} onStartFirstPrompt={onStartFirstPrompt} />);

    await fireEvent.press(radios()[2]);
    expect(radios().map((r) => r.props.accessibilityState.checked)).toEqual([false, false, true]);
    expect(radios()[2].props.accessibilityLabel).toBe(`Another starter question: ${questions[2].text}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Start with this question' }));
    expect(onStartFirstPrompt).toHaveBeenCalledWith(questions[2].id);
  });
});
