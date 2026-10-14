import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { OnboardingStepShell } from '../OnboardingStepShell';
import { TOTAL_ONBOARDING_STEPS, stepIndexOf } from '../onboardingCopy';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});

async function shell(step: number, onSkip = jest.fn()) {
  await render(
    <OnboardingStepShell step={step} onBack={jest.fn()} onSkip={onSkip}>
      <Text>body</Text>
    </OnboardingStepShell>,
  );
  return onSkip;
}

// GOO-1102: Skip must never route around the consent cards.
describe('OnboardingStepShell', () => {
  it.each([
    ['Welcome', 0],
    ['the cloud card', stepIndexOf('collection_consent')],
    ['the analytics card', stepIndexOf('analytics_consent')],
  ])('offers no Skip on %s', async (_name, step) => {
    await shell(step);
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
    expect(screen.getByText('body')).toBeTruthy();
  });

  it('offers Skip on the first step after the cards', async () => {
    const onSkip = await shell(stepIndexOf('ifs_intro'));
    await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('says Done on the last step', async () => {
    await shell(TOTAL_ONBOARDING_STEPS - 1);
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('announces the position within the dots, which start after Welcome', async () => {
    await shell(stepIndexOf('collection_consent'));
    expect(screen.getByLabelText(`Step 1 of ${TOTAL_ONBOARDING_STEPS - 1}`)).toBeTruthy();
  });
});
