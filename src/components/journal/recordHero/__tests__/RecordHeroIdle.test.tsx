import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';

import { RecordHeroIdle } from '../RecordHeroIdle';
import type { PromptOption } from '../../promptGenerator';

jest.mock('../../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../../design-tokens/typography');
  const colors = {
    accent: '#c4956a',
    accentDeep: '#a97b52',
    accentText: '#7a5230',
    textPrimary: '#222',
    textSecondary: '#555',
    textMuted: '#999',
    textOnPrimary: '#fff',
    errorText: '#a33',
    hairline: '#eee',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
jest.mock('../../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// Reduce Motion on: no auto-rotate timer runs under the test.
jest.mock('../../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: () => true }));
// The real menu opens a sheet; the stand-in exposes each action as a button.
jest.mock('../../../ContentMenu', () => {
  const { TouchableOpacity: Touchable, Text: Label } = jest.requireActual('react-native');
  return {
    ContentMenu: ({ actions = [] }: { actions?: { id: string; label: string; onPress: () => void }[] }) =>
      actions.map((a) => (
        <Touchable key={a.id} accessibilityRole="button" accessibilityLabel={a.label} onPress={a.onPress}>
          <Label>{a.label}</Label>
        </Touchable>
      )),
  };
});

const serverPrompt = { id: 'p1', text: 'What part showed up today?' } as unknown as PromptOption;
const otherPrompt = { id: 'p2', text: 'Who did you notice?' } as unknown as PromptOption;

function renderIdle(over: Partial<React.ComponentProps<typeof RecordHeroIdle>> = {}) {
  const props = {
    options: [serverPrompt],
    index: 0,
    onIndexChange: jest.fn(),
    onPress: jest.fn(),
    onRecordFree: jest.fn(),
    onDismissPrompt: jest.fn(),
    ...over,
  };
  return { props, result: render(<RecordHeroIdle {...props} />) };
}

describe('RecordHeroIdle "Stop asking this"', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  it('asks for confirmation before retiring the prompt', async () => {
    const { props, result } = renderIdle();
    await result;
    fireEvent.press(screen.getByLabelText('Stop asking this'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Stop asking this?');
    expect(props.onDismissPrompt).not.toHaveBeenCalled();
  });

  it('retires the prompt only on the destructive confirm', async () => {
    const { props, result } = renderIdle();
    await result;
    fireEvent.press(screen.getByLabelText('Stop asking this'));
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    expect(buttons[0].style).toBe('cancel');
    expect(buttons[1].style).toBe('destructive');
    buttons[1].onPress?.();
    expect(props.onDismissPrompt).toHaveBeenCalledWith('p1');
  });

  it('the pager variant confirms too, and its active dot does not spend the accent', async () => {
    const { props, result } = renderIdle({ options: [serverPrompt, otherPrompt] });
    await result;
    fireEvent.press(screen.getByLabelText('Stop asking this'));
    expect(props.onDismissPrompt).not.toHaveBeenCalled();
    (alertSpy.mock.calls[0][2] as AlertButton[])[1].onPress?.();
    expect(props.onDismissPrompt).toHaveBeenCalledWith('p1');
    expect(JSON.stringify(screen.toJSON())).not.toContain('"backgroundColor":"#c4956a"');
  });
});

it('disables both capture buttons while leaving prompts browsable', async () => {
  const { props, result } = renderIdle({ recordDisabled: true, options: [serverPrompt, otherPrompt] });
  await result;
  expect(screen.getByLabelText('Record a response to this prompt')).toBeDisabled();
  expect(screen.getByLabelText('Record a free entry instead')).toBeDisabled();
  await fireEvent.press(screen.getByLabelText('Record a response to this prompt'));
  await fireEvent.press(screen.getByLabelText('Record a free entry instead'));
  expect(props.onPress).not.toHaveBeenCalled();
  expect(props.onRecordFree).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Next prompt'));
  expect(props.onIndexChange).toHaveBeenCalledWith(1);
});
