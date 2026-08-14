import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

import { ReflectButton } from '../ReflectButton';
import { partSubject } from '../../data/reflectSubject';

/**
 * The first test written against the seam GOO-384 is about: a fully-covered pure module
 * wired incorrectly into the component that uses it.
 *
 * The regression case below would have FAILED on the code that shipped this morning, while
 * the `.ts` suite stayed green — `reflectButtonSurface` was correct and fully covered, and
 * the component called it with the wrong argument. No amount of coverage on the module
 * could have seen that.
 *
 * Note `await render(...)`: RTL v14 made rendering async and moved every query onto
 * `screen`. Destructuring queries off the return value is the v12 API and silently yields
 * an object with no query functions on it — which is the first thing to check if a new
 * test here fails with "is not a function".
 */

// `mock`-prefixed so jest's hoisted mock factory may close over them. The factory is
// lifted above these declarations, and jest only permits that for names it can prove
// are mocks.
const mockOpenReflectRecord = jest.fn();
let mockRecording: { recording: boolean; takeInFlight: boolean };

jest.mock('../recording/RecordingProvider', () => ({
  useRecording: () => ({ ...mockRecording, openReflectRecord: mockOpenReflectRecord }),
}));

jest.mock('../../theme/ThemeContext', () => {
  // The honest mock for `type`: the real makeTypography over the mock palette,
  // so the component sees exactly the shape production hands it (GOO-435).
  const { Colors } = jest.requireActual<typeof import('../../design-tokens/colors')>(
    '../../design-tokens/colors',
  );
  const { makeTypography } = jest.requireActual<typeof import('../../design-tokens/typography')>(
    '../../design-tokens/typography',
  );
  const colors = {
    ...Colors,
    accent: '#c4956a',
    white: '#fff',
    textPrimary: '#222',
    textSecondary: '#555',
  };
  return {
    useTheme: () => ({ colors, type: makeTypography(colors) }),
  };
});

// The icon set reaches for native glyph tables; this button's behaviour does not depend on
// which glyph rendered, only that the control exists and responds.
jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const part = partSubject({ id: 'p1', name: 'The Caretaker', summary: 'Keeps everyone fed.' });
const CONTROL = 'Reflect on The Caretaker';

beforeEach(() => {
  mockOpenReflectRecord.mockClear();
  mockRecording = { recording: false, takeInFlight: false };
});

describe('ReflectButton', () => {
  it('opens the reflect modal on the subject it was given', async () => {
    await render(<ReflectButton subject={part} />);
    await fireEvent.press(screen.getByLabelText(CONTROL));
    expect(mockOpenReflectRecord).toHaveBeenCalledWith(part);
  });

  it('is disabled while a take is running', async () => {
    mockRecording = { recording: true, takeInFlight: true };
    await render(<ReflectButton subject={part} />);
    await fireEvent.press(screen.getByLabelText(CONTROL));
    expect(mockOpenReflectRecord).not.toHaveBeenCalled();
  });

  /**
   * The regression this file exists for. `openReflectRecord` refuses while a start has been
   * DISPATCHED but before `recording` flips true. The button was keyed on `recording`
   * alone, so through that window it rendered enabled and silently swallowed the tap — a
   * dead control, which is the exact thing the disabled state exists to prevent.
   */
  it('is disabled once a start is dispatched, before recording flips true', async () => {
    mockRecording = { recording: false, takeInFlight: true };
    await render(<ReflectButton subject={part} />);

    const control = screen.getByLabelText(CONTROL);
    expect(control.props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(control);
    expect(mockOpenReflectRecord).not.toHaveBeenCalled();
  });

  it('tells a screen reader why it is unavailable rather than just being inert', async () => {
    mockRecording = { recording: false, takeInFlight: true };
    await render(<ReflectButton subject={part} />);
    expect(screen.getByLabelText(CONTROL).props.accessibilityHint).toBe(
      'Finish the recording in progress first.',
    );
  });
});
