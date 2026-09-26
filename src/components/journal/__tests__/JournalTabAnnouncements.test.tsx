import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import JournalTab from '../../../../app/(tabs)/journal';
import {
  IDLE_RECORDING,
  dispatchStart,
  mockBeginRecord,
  mockHandOffRecordTap,
  mockHome,
  refuseStart,
  type BeginRecordOpts,
} from './journalTabMocks';
import { beforeEachJournalTab, speakFreely } from './journalTabHarness';

jest.mock('@sentry/react-native', () => require('./journalTabMocks').journalTabModuleMocks.sentry());
jest.mock('expo-router', () => require('./journalTabMocks').journalTabModuleMocks.expoRouter());
jest.mock('../../../theme/ThemeContext', () => require('./journalTabMocks').journalTabModuleMocks.themeContext());
jest.mock('../../primitives/confirmDestructive', () => require('./journalTabMocks').journalTabModuleMocks.confirmDestructive());
jest.mock('../../GoodPartsIcon', () => require('./journalTabMocks').journalTabModuleMocks.goodPartsIcon());
jest.mock('../../ContentMenu', () => require('./journalTabMocks').journalTabModuleMocks.contentMenu());
jest.mock('../../../store/journalStore', () => require('./journalTabMocks').journalTabModuleMocks.journalStore());
jest.mock('../firstCompletionHandoff', () => require('./journalTabMocks').journalTabModuleMocks.firstCompletionHandoff());
jest.mock('../../../services/firstCompletionSeen', () => require('./journalTabMocks').journalTabModuleMocks.firstCompletionSeen());
jest.mock('../../recording/RecordingProvider', () => require('./journalTabMocks').journalTabModuleMocks.recordingProvider());
jest.mock('../../navigation/PipelineJobsProvider', () => require('./journalTabMocks').journalTabModuleMocks.pipelineJobsProvider());
jest.mock('../../navigation/AppTopBarInsetContext', () => require('./journalTabMocks').journalTabModuleMocks.appTopBarInset());
jest.mock('../../navigation/peekSurfaceState', () => require('./journalTabMocks').journalTabModuleMocks.peekSurfaceState());
jest.mock('../../../hooks/usePermissions', () => require('./journalTabMocks').journalTabModuleMocks.permissions());
jest.mock('../../permissions/MicrophoneAccess', () => require('./journalTabMocks').journalTabModuleMocks.microphoneAccess());
jest.mock('../index', () => require('./journalTabMocks').journalTabModuleMocks.journalIndex());
jest.mock('../journalSelectors', () => require('./journalTabMocks').journalTabModuleMocks.journalSelectors());
jest.mock('../../../hooks/useNetworkStatus', () => require('./journalTabMocks').journalTabModuleMocks.networkStatus());
jest.mock('../../../store/journalStoreSelectors', () => require('./journalTabMocks').journalTabModuleMocks.journalStoreSelectors());
jest.mock('../promptGenerator', () => require('./journalTabMocks').journalTabModuleMocks.promptGenerator());
jest.mock('../firstSessionPrompt', () => require('./journalTabMocks').journalTabModuleMocks.firstSessionPrompt());
jest.mock('../../../hooks/useHomePromptOptions', () => require('./journalTabMocks').journalTabModuleMocks.homeOptionsWithoutProvider());
jest.mock('../../../services/onboardingProfile', () => require('./journalTabMocks').journalTabModuleMocks.onboardingProfile());
jest.mock('../../../store/onboardingSeedGate', () => require('./journalTabMocks').journalTabModuleMocks.onboardingSeedGate());
jest.mock('../../../supabase/config', () => require('./journalTabMocks').journalTabModuleMocks.supabaseConfig());

beforeEach(beforeEachJournalTab);

// GOO-726: the status under a Record is drawn text, which reaches no one who cannot see it.
describe('JournalTab, a blocked start is announced', () => {
  const HINT = 'Voice model is preparing';
  let announce: jest.SpyInstance;
  beforeEach(() => {
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  });
  afterEach(() => announce.mockRestore());

  it('announces the hint a refused Record raises, on every refused tap', async () => {
    mockBeginRecord.mockImplementation((_id, opts) => {
      mockHome.recording = { ...IDLE_RECORDING, hint: HINT };
      return refuseStart('model', opts);
    });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));

    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith(HINT);
  });

  it('announces the error a dispatched free take fails with, once it arrives', async () => {
    mockBeginRecord.mockImplementation(dispatchStart);
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());
    expect(announce).not.toHaveBeenCalled();
    mockHome.recording = { ...IDLE_RECORDING, error: 'Could not start recording' };
    await screen.rerender(<JournalTab />);

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  // The consent sheet holds the take, so the tap itself is refused with nothing to say. The
  // sheet's Accept dispatches it later through opts.onStart, and a start that then fails must
  // still be spoken.
  it('announces the error a take the consent sheet held fails with, after Accept', async () => {
    let held: BeginRecordOpts | undefined;
    mockBeginRecord.mockImplementation((_id, opts) => {
      held = opts;
      return refuseStart('consent', opts);
    });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));
    // Accept dispatches the held take: in flight from this render, as on a tap.
    await act(async () => {
      mockHome.recording = { ...IDLE_RECORDING, takeInFlight: true };
      held?.onStart?.();
    });
    expect(announce).not.toHaveBeenCalled();
    mockHome.recording = { ...IDLE_RECORDING, error: 'Could not start recording' };
    await screen.rerender(<JournalTab />);

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  it('announces nothing for a status no tap on home raised', async () => {
    mockHome.recording = { ...IDLE_RECORDING, hint: HINT };
    await render(<JournalTab />);

    expect(screen.getByTestId('record-status')).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
  });

  // PR #554 (Copilot): the paywall and the consent sheet raise no status, so the status in the
  // render after the tap is whatever an earlier take left. Spoken, it answers a tap it is not
  // about and talks over the sheet. (The provider now also clears it as the attempt begins; this
  // mock keeps it, so the screen's own rule is what is tested.)
  it.each([
    ['the paywall', 'paywall', { hint: 'Recording stopped because GoodParts was interrupted. Saving your entry…' }],
    ['the consent sheet', 'consent', { error: 'Could not save your recording. Try again.' }],
  ])('announces nothing when %s refuses the tap, whatever an earlier take left', async (_by, reason, leftover) => {
    mockHome.recording = { ...IDLE_RECORDING, ...leftover };
    mockBeginRecord.mockImplementation((_id, opts) => refuseStart(reason, opts));
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));

    expect(mockBeginRecord).toHaveBeenCalledTimes(1);
    expect(announce).not.toHaveBeenCalled();
  });

  // GOO-732: home leaving with its start still opening the mic takes the tap away unanswered. The
  // provider, which outlives it, answers it (useOrphanedStartAnnouncement).
  it('hands a start still in flight to the provider when home goes', async () => {
    mockBeginRecord.mockImplementation(dispatchStart);
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());
    await screen.unmount();

    expect(mockHandOffRecordTap).toHaveBeenCalledTimes(1);
    expect(mockHandOffRecordTap).toHaveBeenCalledWith('dispatched', null);
    expect(announce).not.toHaveBeenCalled();
  });

  // A start cancelled while the mic opens settles with no status; a later one is not its answer.
  it('announces nothing raised after a dispatched start settled with nothing to say', async () => {
    mockBeginRecord.mockImplementation(dispatchStart);
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());
    mockHome.recording = { ...IDLE_RECORDING };
    await screen.rerender(<JournalTab />);
    mockHome.recording = { ...IDLE_RECORDING, hint: HINT };
    await screen.rerender(<JournalTab />);

    expect(announce).not.toHaveBeenCalled();
  });
});
