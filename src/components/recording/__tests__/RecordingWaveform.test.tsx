import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { RecordingWaveform } from '../RecordingWaveform';
import type { RecordingLevel } from '../../../services/recordingLevel';

let mockReduceMotion: boolean | null = false;
jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: () => mockReduceMotion }));
jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});

afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it('reads mic levels, drops stale input, and releases its timer on unmount', async () => {
  jest.useFakeTimers();
  const interval = jest.spyOn(global, 'setInterval');
  const clear = jest.spyOn(global, 'clearInterval');
  mockReduceMotion = false;
  const audioLevel = { current: null as RecordingLevel | null };
  const view = await render(<RecordingWaveform audioLevel={audioLevel} />);
  expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(0);
  audioLevel.current = { level: 0.7, at: Date.now() };
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(70);
  await act(async () => { jest.advanceTimersByTime(600); });
  expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(0);
  await view.unmount();
  expect(clear).toHaveBeenCalledWith(interval.mock.results[0].value);
});

it('uses text without moving bars while Reduce Motion is on or unresolved', async () => {
  jest.useFakeTimers();
  const interval = jest.spyOn(global, 'setInterval');
  const clear = jest.spyOn(global, 'clearInterval');
  mockReduceMotion = null;
  const audioLevel = { current: null as RecordingLevel | null };
  const view = await render(<RecordingWaveform audioLevel={audioLevel} />);
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByText('Microphone input: quiet')).toBeTruthy();
  mockReduceMotion = true;
  await view.rerender(<RecordingWaveform audioLevel={audioLevel} />);
  await act(async () => {
    jest.advanceTimersByTime(900);
    audioLevel.current = { level: 0.7, at: Date.now() };
    jest.advanceTimersByTime(100);
  });
  expect(screen.getByText('Microphone input: sound detected')).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
  await view.unmount();
  expect(clear).toHaveBeenCalledWith(interval.mock.results[0].value);
});
