import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PromptListenButton } from '../PromptListenButton';

// A stand-in for the one speech controller: it keeps which reading is active and tells its
// subscribers, like the real one, and records what the button asked of it.
let mockActive: string | null = null;
const mockListeners = new Set<() => void>();
const mockNotify = () => mockListeners.forEach((listener) => listener());
const mockPlay = jest.fn();
const mockStopSpeech = jest.fn();
const mockWarm = jest.fn();
let mockPathname = '/prompt/s1';
let mockUid = 'u1';
let mockRecordingActive = false;

jest.mock('../../../services/insightSpeech', () => ({
  spokenInsightId: () => mockActive,
  subscribeInsightSpeech: (listener: () => void) => { mockListeners.add(listener); return () => { mockListeners.delete(listener); }; },
  playInsightSpeech: (...args: unknown[]) => mockPlay(...args),
  stopInsightSpeech: (...args: unknown[]) => mockStopSpeech(...args),
  warmSpeechEngine: () => mockWarm(),
}));
jest.mock('../../../services/recording', () => ({ isRecordingActive: () => mockRecordingActive }));
jest.mock('expo-router', () => ({ usePathname: () => mockPathname }));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (select: (s: { uid: string }) => unknown) => select({ uid: mockUid }),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const QUESTION = 'What did the Critic want you to notice today?';
type PlayArgs = [string, string, () => boolean, () => void, () => void];
const lastPlay = () => mockPlay.mock.calls.at(-1) as PlayArgs;
const listen = () => screen.getByRole('button', { name: 'Listen to the question, then record' });
const stopButton = () => screen.getByRole('button', { name: 'Stop reading the question' });

async function renderButton(props: Partial<React.ComponentProps<typeof PromptListenButton>> = {}) {
  const onFinished = props.onFinished ?? jest.fn();
  const utils = await render(
    <PromptListenButton speechId="prompt:s1" text={QUESTION} disabled={false} onFinished={onFinished} {...props} />,
  );
  return { onFinished, utils };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockActive = null;
  mockListeners.clear();
  mockPathname = '/prompt/s1';
  mockUid = 'u1';
  mockRecordingActive = false;
  mockPlay.mockImplementation((id: string) => { mockActive = id; mockNotify(); return Promise.resolve(); });
  mockStopSpeech.mockImplementation(() => { mockActive = null; mockNotify(); return Promise.resolve(); });
});

it('reads the question aloud on a tap, and turns into its stop while reading', async () => {
  await renderButton();
  expect(listen()).toBeTruthy();
  expect(listen().props.accessibilityHint).toBe('Recording starts when the question ends.');
  // Sighted users are told the tap also records, as the screen reader label says.
  expect(screen.getByText('Listen, then record')).toBeTruthy();
  expect(mockWarm).toHaveBeenCalledTimes(1);
  await fireEvent.press(listen());
  const [id, text] = lastPlay();
  expect(id).toBe('prompt:s1');
  expect(text).toBe(QUESTION);
  expect(screen.getByText('Stop')).toBeTruthy();
  await fireEvent.press(stopButton());
  expect(mockStopSpeech).toHaveBeenCalledWith('prompt:s1');
  expect(mockPlay).toHaveBeenCalledTimes(1);
  expect(listen()).toBeTruthy();
});

it('opens the recorder through the latest onFinished once the question ends', async () => {
  const first = jest.fn();
  const { utils } = await renderButton({ onFinished: first });
  await fireEvent.press(listen());
  const latest = jest.fn();
  await utils.rerender(<PromptListenButton speechId="prompt:s1" text={QUESTION} disabled={false} onFinished={latest} />);
  await act(async () => lastPlay()[4]());
  expect(latest).toHaveBeenCalledTimes(1);
  expect(first).not.toHaveBeenCalled();
});

it('only reads while no take is live or starting', async () => {
  await renderButton();
  await fireEvent.press(listen());
  const canPlay = lastPlay()[2];
  expect(canPlay()).toBe(true);
  mockRecordingActive = true;
  expect(canPlay()).toBe(false);
});

it('keeps Stop available while reading, even once Record is disabled', async () => {
  const { utils } = await renderButton();
  await fireEvent.press(listen());
  await utils.rerender(<PromptListenButton speechId="prompt:s1" text={QUESTION} disabled onFinished={jest.fn()} />);
  expect(stopButton()).toBeEnabled();
  await fireEvent.press(stopButton());
  expect(mockStopSpeech).toHaveBeenCalledWith('prompt:s1');
});

it('does nothing while disabled, or when there is no question to read', async () => {
  const { utils } = await renderButton({ disabled: true });
  expect(listen()).toBeDisabled();
  await fireEvent.press(listen());
  await utils.rerender(<PromptListenButton speechId="prompt:s1" text="   " disabled={false} onFinished={jest.fn()} />);
  expect(listen()).toBeDisabled();
  expect(mockPlay).not.toHaveBeenCalled();
});

it('stops its reading when it unmounts, or the screen, account or question changes', async () => {
  const { utils } = await renderButton();
  mockPathname = '/part/p1';
  await utils.rerender(<PromptListenButton speechId="prompt:s1" text={QUESTION} disabled={false} onFinished={jest.fn()} />);
  expect(mockStopSpeech).toHaveBeenLastCalledWith('prompt:s1');
  mockUid = 'u2';
  await utils.rerender(<PromptListenButton speechId="prompt:s1" text={QUESTION} disabled={false} onFinished={jest.fn()} />);
  await utils.rerender(<PromptListenButton speechId="prompt:s1" text="Another question?" disabled={false} onFinished={jest.fn()} />);
  expect(mockStopSpeech).toHaveBeenCalledTimes(3);
  await utils.unmount();
  expect(mockStopSpeech).toHaveBeenCalledTimes(4);
});

it('says so when the question cannot be read or the reading cannot be stopped', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderButton();
  mockPlay.mockImplementationOnce(() => Promise.reject(new Error('no engine')));
  await fireEvent.press(listen());
  expect(alert).toHaveBeenLastCalledWith('Couldn’t read this question aloud', 'Check your device’s speech settings and try again.');
  await act(async () => lastPlay()[3]());
  expect(alert).toHaveBeenCalledTimes(2);
  await fireEvent.press(listen());
  mockStopSpeech.mockImplementationOnce(() => Promise.reject(new Error('stuck')));
  await fireEvent.press(stopButton());
  expect(alert).toHaveBeenLastCalledWith('Couldn’t stop reading this question', 'Check your device’s speech settings and try again.');
});
