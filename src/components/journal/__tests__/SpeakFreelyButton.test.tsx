import { fireEvent, render, screen } from '@testing-library/react-native';
import { SpeakFreelyButton } from '../SpeakFreelyButton';

// GOO-977: the disabled state reaches assistive technology, not only press handling.

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

describe('SpeakFreelyButton', () => {
  it('announces itself as disabled and ignores presses while disabled', async () => {
    const onRecord = jest.fn();
    await render(<SpeakFreelyButton onRecord={onRecord} disabled />);
    const button = screen.getByRole('button', { name: 'Speak freely' });
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await fireEvent.press(button);
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('announces itself as enabled and records a free take when enabled', async () => {
    const onRecord = jest.fn();
    await render(<SpeakFreelyButton onRecord={onRecord} disabled={false} />);
    const button = screen.getByRole('button', { name: 'Speak freely' });
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    await fireEvent.press(button);
    expect(onRecord).toHaveBeenCalledWith(null);
  });
});
