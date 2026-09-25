import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { pinDay } from '../../../../test-support/localDayFixture';
import {
  dispatchStart,
  mockBeginRecord,
  mockHandOffRecordTap,
  mockRecordingStore,
  refuseStart,
  type BeginRecordOpts,
} from './promptDetailMocks';
import { SAVE_FAILED, beforeEachPromptDetail, recordButton, renderScreen } from './promptDetailHarness';

jest.mock('expo-router', () => require('./promptDetailMocks').promptDetailModuleMocks.expoRouter());
jest.mock('react-native-safe-area-context', () => require('./promptDetailMocks').promptDetailModuleMocks.safeAreaContext());
jest.mock('../../../theme/ThemeContext', () => require('./promptDetailMocks').promptDetailModuleMocks.themeContext());
jest.mock('../../GoodPartsIcon', () => require('./promptDetailMocks').promptDetailModuleMocks.goodPartsIcon());
jest.mock('../../../store/journalStore', () => require('./promptDetailMocks').promptDetailModuleMocks.journalStore());
jest.mock('../../../services/onboardingProfile', () => require('./promptDetailMocks').promptDetailModuleMocks.onboardingProfile());
jest.mock('../../recording/RecordingProvider', () => require('./promptDetailMocks').promptDetailModuleMocks.recordingProvider());
jest.mock('../../../services/recording', () => require('./promptDetailMocks').promptDetailModuleMocks.recordingService());
jest.mock('../../../hooks/usePermissions', () => require('./promptDetailMocks').promptDetailModuleMocks.permissions());
jest.mock('../../permissions/MicrophoneAccess', () => require('./promptDetailMocks').promptDetailModuleMocks.microphoneAccess());

beforeEach(beforeEachPromptDetail);

// What a screen reader hears when Record's start is refused or fails. The other recording cases
// are in PromptDetailScreen.test.tsx, under the same describe.
describe('PromptDetail, recording', () => {
  // GOO-726: drawn under Record is not enough for someone who cannot see it.
  it('announces a blocked start to a screen reader, on every refused tap', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const hint = 'Voice model is preparing';
    mockBeginRecord.mockImplementation((_id, opts) => {
      mockRecordingStore.setState({ hint });
      return refuseStart('model', opts);
    });
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());
    await fireEvent.press(recordButton());

    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith(hint);
  });

  it('announces the error a dispatched start fails with', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The take is in flight from the tap's render, as the provider dispatches it.
    mockBeginRecord.mockImplementation((id, opts) => {
      mockRecordingStore.setState({ takeInFlight: true, activePromptKey: 'daily' });
      return dispatchStart(id, opts);
    });
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());
    expect(announce).not.toHaveBeenCalled();
    await act(async () =>
      mockRecordingStore.setState({ error: 'Could not start recording', takeInFlight: false, activePromptKey: null }),
    );

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  // GOO-732: Back while the start is still opening the mic takes the tap away unanswered. The
  // provider, which outlives this screen, answers it (useOrphanedStartAnnouncement).
  it('hands a start still in flight to the provider when the screen goes', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mockBeginRecord.mockImplementation((id, opts) => {
      mockRecordingStore.setState({ takeInFlight: true, activePromptKey: 'daily' });
      return dispatchStart(id, opts);
    });
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());
    await screen.unmount();

    expect(mockHandOffRecordTap).toHaveBeenCalledTimes(1);
    expect(mockHandOffRecordTap).toHaveBeenCalledWith('dispatched', null);
    expect(announce).not.toHaveBeenCalled();
  });

  // The consent sheet holds the take, so the tap is refused with nothing to say yet; its Accept
  // dispatches the take through opts.onStart, and a start that then fails is still spoken.
  it('announces the error a take the consent sheet held fails with, after Accept', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    let held: BeginRecordOpts | undefined;
    mockBeginRecord.mockImplementation((_id, opts) => {
      held = opts;
      return refuseStart('consent', opts);
    });
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());
    // Accept dispatches the held take: in flight from this render, as on a tap.
    await act(async () => {
      mockRecordingStore.setState({ takeInFlight: true, activePromptKey: 'daily' });
      held?.onStart?.();
    });
    expect(announce).not.toHaveBeenCalled();
    await act(async () =>
      mockRecordingStore.setState({ error: 'Could not start recording', takeInFlight: false, activePromptKey: null }),
    );

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  // PR #554 (Copilot): the paywall and the consent sheet raise no status, so what shows under
  // Record in the render after the tap is what an earlier take left. It is not this tap's to
  // speak. (The provider now also clears it as the attempt begins; this mock keeps it, so the
  // screen's own rule is what is tested.)
  it.each([
    ['the paywall', 'paywall', { hint: 'Recording stopped because GoodParts was interrupted. Saving your entry…' }],
    ['the consent sheet', 'consent', { error: SAVE_FAILED }],
  ])('announces nothing when %s refuses the tap, whatever an earlier take left', async (_by, reason, leftover) => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mockRecordingStore.setState(leftover);
    mockBeginRecord.mockImplementation((_id, opts) => refuseStart(reason, opts));
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());

    expect(mockBeginRecord).toHaveBeenCalledTimes(1);
    expect(announce).not.toHaveBeenCalled();
  });
});
