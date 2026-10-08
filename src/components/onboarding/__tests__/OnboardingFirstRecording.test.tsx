import { fireEvent, render, screen } from '@testing-library/react-native';

import { OnboardingFirstRecording } from '../OnboardingFirstRecording';
import { IMPORT_COPY } from '../../journalImport/journalImportCopy';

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
