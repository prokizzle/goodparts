import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { StoreApi, UseBoundStore } from 'zustand';

import LetterRoute from '../../../../app/letter';
import { useJournalStore } from '../../../store/journalStore';
import { confirmDestructive } from '../../primitives/confirmDestructive';
import { SAVE_GATE_MESSAGE } from '../../../services/recordingFlowMessages';
import { LETTER_COPY } from '../letterCopy';
import { CONSENT_ROW_LABEL } from '../../consent/consentToggleCopy';
import { COLLECTION_NOTE_COPY } from '../../consent/collectionNoteCopy';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';

// GOO-787: the unsent-letter flow, end to end. Choose who, write or record, and it is saved to the
// journal. Nothing is written before Save or before a take stops, and nothing sends or shares it.

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
let mockUseSupabase = true;
let mockParams: Record<string, string> = {};
let mockGranted = true;
const mockVisitButton = jest.fn((_props: unknown) => null);

const mockDispatch = jest.fn();
type RemoveGuard = { prevent: boolean; onPrevent: (e: { data: { action: unknown } }) => void };
let mockGuard: RemoveGuard | null = null;
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace, push: jest.fn(), canGoBack: () => mockCanGoBack }),
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ dispatch: mockDispatch }),
}));
jest.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (prevent: boolean, onPrevent: RemoveGuard['onPrevent']) => {
    mockGuard = { prevent, onPrevent };
  },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette, 1) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// Real zustand stores in the journal's and the recording flow's place, so a change inside act
// re-renders the screen as the app's stores do.
jest.mock('../../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({})) };
});
jest.mock('../../recording/RecordingProvider', () => {
  const { create } = jest.requireActual('zustand');
  const store = create(() => ({}));
  return { useRecording: () => store(), mockRecordingStore: store };
});
jest.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({ allGranted: mockGranted, refresh: jest.fn() }),
}));
jest.mock('../../permissions/MicrophoneAccess', () => {
  const { Text } = jest.requireActual('react-native');
  return { MicrophoneAccess: () => <Text>Microphone access</Text> };
});
jest.mock('../../../hooks/useBlockedStartAnnouncement', () => ({ useBlockedStartAnnouncement: () => jest.fn() }));
jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../visit/VisitButton', () => ({ VisitButton: (props: unknown) => mockVisitButton(props) }));
jest.mock('../../primitives/confirmDestructive', () => ({ confirmDestructive: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../services/crisisResourceLink', () => ({ openCrisisResource: jest.fn() }));
// GOO-918: the collection gate, as each screen sees it. Granted unless a test says otherwise.
const mockGate: {
  status: 'granted' | 'missing' | 'unknown' | 'checking';
  check: jest.Mock;
  grant: jest.Mock;
  granting: boolean;
  grantFailed: boolean;
} = {
  status: 'granted',
  check: jest.fn(async () => mockGate.status),
  grant: jest.fn(async () => true),
  granting: false,
  grantFailed: false,
};
jest.mock('../../../hooks/useCollectionGrant', () => ({ useCollectionGrant: () => mockGate }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../services/openExternalLink', () => ({
  createLinkTaps: () => ({ open: jest.fn(async () => 'system'), cancel: jest.fn() }),
}));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const recordingStore = (jest.requireMock('../../recording/RecordingProvider') as { mockRecordingStore: UseBoundStore<StoreApi<Record<string, unknown>>> })
  .mockRecordingStore;
const confirm = confirmDestructive as jest.Mock;

const OPENED = Date.parse('2026-09-30T10:00:00.000Z');
const KEY = `letter:${OPENED}`;
const FIVE = 'I see how hard you work.';
const PARTS = [
  { id: 'p1', name: 'The Critic', roleCategory: 'manager' },
  { id: 'p2', name: 'Self', roleCategory: 'unknown' },
];
const MENTIONS = [
  { id: 'm1', name: 'Maya', type: 'person' },
  { id: 'm2', name: 'Biscuit', type: 'pet' },
];

let addEntry: jest.Mock;
let beginRecord: jest.Mock;
let showPaywall: jest.Mock;

function mountStore(patch: Record<string, unknown> = {}) {
  store.setState(
    {
      uid: 'u1',
      sessionEpoch: 0,
      accountDataGeneration: 0,
      parts: PARTS,
      mentions: MENTIONS,
      addEntry,
      sessionIdentity: () => ({ uid: store.getState().uid, epoch: store.getState().sessionEpoch }),
      ...patch,
    },
    true,
  );
}

function mountRecording(patch: Record<string, unknown> = {}) {
  recordingStore.setState(
    {
      recording: false,
      takeInFlight: false,
      activePromptKey: null,
      error: null,
      hint: null,
      takeOutcomes: {},
      beginRecord,
      showPaywall,
      handOffRecordTap: jest.fn(),
      ...patch,
    },
    true,
  );
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const radio = (name: string) => screen.getByRole('radio', { name });
const letterField = () => screen.getByLabelText(LETTER_COPY.letterLabel);
const saveButton = () => button(LETTER_COPY.save);

async function toCritic() {
  await render(<LetterRoute />);
  await fireEvent.press(radio('To one of my parts'));
  await fireEvent.press(radio('The Critic'));
  await fireEvent.press(button(LETTER_COPY.continue));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
  mockUseSupabase = true;
  mockParams = {};
  mockGranted = true;
  mockGate.status = 'granted';
  jest.spyOn(Date, 'now').mockImplementation(() => OPENED);
  addEntry = jest.fn().mockResolvedValue('entry-1');
  beginRecord = jest.fn(() => true);
  showPaywall = jest.fn();
  mountStore();
  mountRecording();
});

afterEach(() => jest.restoreAllMocks());

describe('choosing who the letter is to', () => {
  it('opens on the five kinds, with nothing to save and nothing that sends or shares', async () => {
    await render(<LetterRoute />);
    expect(screen.getByRole('header', { name: LETTER_COPY.kindHeading })).toBeTruthy();
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual([
      'To one of my parts',
      'From one of my parts',
      'To someone in my life',
      'To my past self',
      'To my future self',
    ]);
    expect(screen.queryByRole('button', { name: LETTER_COPY.save })).toBeNull();
    expect(screen.queryByText(/send|share|email|mail|recipient/i)).toBeNull();
  });

  it('offers only the roster’s parts, never one named Self, and continues once one is chosen', async () => {
    await render(<LetterRoute />);
    await fireEvent.press(radio('From one of my parts'));
    expect(screen.getByRole('header', { name: LETTER_COPY.fromPartHeading })).toBeTruthy();
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['The Critic']);
    expect(button(LETTER_COPY.continue).props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(radio('The Critic'));
    await fireEvent.press(button(LETTER_COPY.continue));
    expect(screen.getByRole('header', { name: 'From The Critic' })).toBeTruthy();
  });

  it('says where parts come from when there are none yet', async () => {
    mountStore({ parts: [] });
    await render(<LetterRoute />);
    await fireEvent.press(radio('To one of my parts'));
    expect(screen.getByText(LETTER_COPY.partsEmpty)).toBeTruthy();
  });

  it('offers people only, and takes a typed name in their place', async () => {
    await render(<LetterRoute />);
    await fireEvent.press(radio('To someone in my life'));
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Maya']);
    const name = screen.getByLabelText(LETTER_COPY.personNameLabel);
    expect(name.props.maxLength).toBe(120);
    await fireEvent.changeText(name, '  Sam ');
    await fireEvent.press(button(LETTER_COPY.continue));
    expect(screen.getByRole('header', { name: 'To Sam' })).toBeTruthy();
  });

  it('goes straight to the words for a letter to oneself, and back with Change', async () => {
    await render(<LetterRoute />);
    await fireEvent.press(radio('To my past self'));
    expect(screen.getByRole('header', { name: 'To my past self' })).toBeTruthy();
    await fireEvent.press(button(LETTER_COPY.change));
    expect(screen.getByRole('header', { name: LETTER_COPY.kindHeading })).toBeTruthy();
  });

  it('changes a part letter’s part from the words, and its kind from there', async () => {
    await toCritic();
    await fireEvent.press(button(LETTER_COPY.change));
    expect(screen.getByRole('header', { name: LETTER_COPY.partHeading })).toBeTruthy();
    await fireEvent.press(button(LETTER_COPY.change));
    expect(screen.getByRole('header', { name: LETTER_COPY.kindHeading })).toBeTruthy();
  });

  it('opens already addressed from part detail, even to a part the store does not hold', async () => {
    mockParams = { kind: 'to_part', partId: 'p9', partName: 'The Dreamer' };
    await render(<LetterRoute />);
    expect(screen.getByRole('header', { name: 'To The Dreamer' })).toBeTruthy();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());
    expect(addEntry.mock.calls[0][3].addressee).toEqual({ kind: 'to_part', partId: 'p9' });
    // The store does not hold the part, so there is no role to gate a Visit on: the letter ends.
    expect(await screen.findByText(LETTER_COPY.savedTitle)).toBeTruthy();
    expect(mockVisitButton).not.toHaveBeenCalled();
  });
});

describe('a typed letter', () => {
  it('saves once it has the minimum words, as a letter, then offers a Visit with its part', async () => {
    await toCritic();
    await fireEvent.changeText(letterField(), 'Dear Critic, hello');
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText(LETTER_COPY.fewWords)).toBeTruthy();

    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());

    expect(addEntry).toHaveBeenCalledTimes(1);
    expect(addEntry).toHaveBeenCalledWith(FIVE, undefined, null, {
      addressee: { kind: 'to_part', partId: 'p1' },
      clientKey: KEY,
      expectedUid: 'u1',
    });
    expect(await screen.findByRole('header', { name: LETTER_COPY.savedTitle })).toBeTruthy();
    expect(screen.getByText(LETTER_COPY.savedBody)).toBeTruthy();
    expect(mockVisitButton).toHaveBeenLastCalledWith({ partId: 'p1', partName: 'The Critic', roleCategory: 'manager' });
    // Nothing that counts letters, and nothing that sends one.
    expect(screen.queryByText(/\d/)).toBeNull();
    expect(screen.queryByText(/send|share|email|recipient/i)).toBeNull();

    await fireEvent.press(button(LETTER_COPY.backHome));
    expect(mockBack).toHaveBeenCalled();
  });

  it('ends cleanly, with no Visit, for a letter to a person', async () => {
    await render(<LetterRoute />);
    await fireEvent.press(radio('To someone in my life'));
    await fireEvent.press(radio('Maya'));
    await fireEvent.press(button(LETTER_COPY.continue));
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());
    expect(addEntry.mock.calls[0][3].addressee).toEqual({ kind: 'to_person', personId: 'm1' });
    expect(await screen.findByText(LETTER_COPY.savedTitle)).toBeTruthy();
    expect(mockVisitButton).not.toHaveBeenCalled();
  });

  it('keeps the words after a failure and resends the same letter on Try again', async () => {
    addEntry.mockRejectedValueOnce(new Error('Network request failed'));
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());

    expect(await screen.findByText(LETTER_COPY.failedRetry)).toBeTruthy();
    expect(letterField().props.editable).toBe(false);
    expect(screen.queryByRole('button', { name: LETTER_COPY.change })).toBeNull();
    await fireEvent.press(button(LETTER_COPY.tryAgain));
    expect(addEntry).toHaveBeenCalledTimes(2);
    expect(addEntry.mock.calls[1]).toEqual(addEntry.mock.calls[0]);
    expect(await screen.findByText(LETTER_COPY.savedTitle)).toBeTruthy();
  });

  it('lets the addressee change after the letter door refused it', async () => {
    addEntry.mockRejectedValueOnce({ message: 'letter_part_not_owned [code=42501]' });
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());
    expect(await screen.findByText(LETTER_COPY.failedAddressee)).toBeTruthy();
    expect(letterField().props.editable).toBe(true);
    expect(button(LETTER_COPY.change)).toBeTruthy();
  });

  it('opens the paywall when the free entries are used up', async () => {
    addEntry.mockRejectedValueOnce({ message: 'trial_exhausted [code=P0001]' });
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());
    expect(await screen.findByText(SAVE_GATE_MESSAGE)).toBeTruthy();
    expect(showPaywall).toHaveBeenCalledTimes(1);
    expect(showPaywall).toHaveBeenCalledWith('trial_gate');
  });

  it('says the account changed when it moved while the save was in flight', async () => {
    let resolve!: (id: string) => void;
    addEntry.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());
    await act(async () => {
      store.setState({ sessionEpoch: 1 });
      resolve('entry-1');
    });
    expect(await screen.findByText(LETTER_COPY.failedAccount)).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button(LETTER_COPY.backHome));
    expect(mockBack).toHaveBeenCalled();
  });

  it('sends only once for a double tap', async () => {
    addEntry.mockReturnValueOnce(new Promise(() => {}));
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());
    await fireEvent.press(button(LETTER_COPY.saving));
    expect(addEntry).toHaveBeenCalledTimes(1);
  });
});

describe('a typed letter without the collection grant (GOO-918)', () => {
  const collectionSwitch = () => screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection });

  it('shows the inline note, sends nothing on Save and keeps the words; once granted, Save sends', async () => {
    mockGate.status = 'missing';
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy();
    await fireEvent.press(saveButton());
    expect(mockGate.check).toHaveBeenCalled();
    expect(addEntry).not.toHaveBeenCalled();
    expect(letterField().props.value).toBe(FIVE);
    expect(letterField().props.editable).not.toBe(false);

    await fireEvent(collectionSwitch(), 'valueChange', true);
    expect(mockGate.grant).toHaveBeenCalledTimes(1);
    mockGate.status = 'granted';
    await fireEvent.press(saveButton());
    expect(addEntry).toHaveBeenCalledTimes(1);
    expect(addEntry.mock.calls[0][0]).toBe(FIVE);
  });

  it('says it could not check, and sends nothing, while the grant is unknown', async () => {
    mockGate.status = 'unknown';
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());
    expect(screen.getByText(COLLECTION_NOTE_COPY.unknown)).toBeTruthy();
    expect(addEntry).not.toHaveBeenCalled();
  });

  it('keeps the letter a draft when the store refuses it for the grant', async () => {
    addEntry.mockRejectedValueOnce(new CollectionGrantRequiredError('missing'));
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(saveButton());
    expect(addEntry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(LETTER_COPY.failedRetry)).toBeNull();
    expect(letterField().props.value).toBe(FIVE);
    expect(letterField().props.editable).not.toBe(false);
    await fireEvent.press(saveButton());
    expect(addEntry).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(LETTER_COPY.savedTitle)).toBeTruthy();
  });
});

describe('a recorded letter', () => {
  async function toFutureSelfRecording() {
    await render(<LetterRoute />);
    await fireEvent.press(radio('To my future self'));
    await fireEvent.press(radio(LETTER_COPY.modeRecord));
  }

  it('records the letter as a take addressed to its kind, and is done when the take is saved', async () => {
    await toFutureSelfRecording();
    await fireEvent.press(button(LETTER_COPY.record));
    expect(beginRecord).toHaveBeenCalledWith(null, {
      addressee: { kind: 'to_self_future' },
      promptText: 'To my future self',
      promptKey: KEY,
      onStart: expect.any(Function),
      onRefused: expect.any(Function),
    });

    await act(async () => recordingStore.setState({ recording: true, takeInFlight: true, activePromptKey: KEY }));
    // Who and how are held while the take records.
    expect(screen.queryByRole('button', { name: LETTER_COPY.change })).toBeNull();
    expect(button(LETTER_COPY.record).props.accessibilityState).toEqual({ disabled: true });

    await act(async () => recordingStore.setState({ recording: false, takeInFlight: false, activePromptKey: null }));
    expect(screen.queryByText(LETTER_COPY.savedRecordedTitle)).toBeNull();
    await act(async () => recordingStore.setState({ takeOutcomes: { [KEY]: 'saved' } }));
    // Stored on the phone, not yet a letter the server has kept: it promises only the recording.
    expect(screen.getByRole('header', { name: LETTER_COPY.savedRecordedTitle })).toBeTruthy();
    expect(screen.getByText(LETTER_COPY.savedRecordedBody)).toBeTruthy();
    expect(screen.queryByText(LETTER_COPY.savedTitle)).toBeNull();
    expect(screen.queryByText(LETTER_COPY.savedBody)).toBeNull();
    expect(addEntry).not.toHaveBeenCalled();
  });

  it('offers to record again when the take failed to save', async () => {
    await toFutureSelfRecording();
    await fireEvent.press(button(LETTER_COPY.record));
    await act(async () => recordingStore.setState({ recording: true, takeInFlight: true, activePromptKey: KEY }));
    await act(async () =>
      recordingStore.setState({ recording: false, takeInFlight: false, activePromptKey: null, takeOutcomes: { [KEY]: 'failed' } }),
    );
    expect(screen.getByText(LETTER_COPY.failedRecording)).toBeTruthy();
    await fireEvent.press(button(LETTER_COPY.recordAgain));
    expect(beginRecord).toHaveBeenCalledTimes(2);
  });

  it('waits for another take in flight, and for the microphone', async () => {
    mountRecording({ takeInFlight: true, activePromptKey: 'prompt:other' });
    await toFutureSelfRecording();
    expect(button(LETTER_COPY.record).props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(button(LETTER_COPY.record));
    expect(beginRecord).not.toHaveBeenCalled();
  });

  it('shows the grant row when the microphone is not granted', async () => {
    mockGranted = false;
    await toFutureSelfRecording();
    expect(screen.getByText('Microphone access')).toBeTruthy();
    expect(button(LETTER_COPY.record).props.accessibilityState).toEqual({ disabled: true });
  });
});

describe('leaving mid-letter', () => {
  it('leaves at once with nothing written, and saves nothing', async () => {
    await toCritic();
    await fireEvent.press(button('Back'));
    expect(confirm).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
    expect(addEntry).not.toHaveBeenCalled();
  });

  it('asks first with words written, and saves nothing either way', async () => {
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await fireEvent.press(button('Back'));
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: LETTER_COPY.leaveTitle, confirmLabel: LETTER_COPY.leaveConfirm, cancelLabel: LETTER_COPY.leaveCancel }),
    );
    expect(mockBack).not.toHaveBeenCalled();
    await act(async () => confirm.mock.calls[0][0].onConfirm());
    expect(mockBack).toHaveBeenCalled();
    expect(addEntry).not.toHaveBeenCalled();
  });

  // GOO-787 review: iOS swipe-back and Android's back button leave the screen without the on-screen
  // Back, so the screen itself refuses to go with typed words and asks the same question.
  describe('by gesture or the system back', () => {
    const POP = { type: 'POP' };
    const guard = () => mockGuard as RemoveGuard;

    it('lets the screen go with nothing written', async () => {
      await toCritic();
      expect(guard().prevent).toBe(false);
    });

    it('asks first with words written, and goes only on Leave', async () => {
      await toCritic();
      await fireEvent.changeText(letterField(), FIVE);
      expect(guard().prevent).toBe(true);
      await act(async () => guard().onPrevent({ data: { action: POP } }));
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ title: LETTER_COPY.leaveTitle, message: LETTER_COPY.leaveMessage, confirmLabel: LETTER_COPY.leaveConfirm }),
      );
      expect(mockDispatch).not.toHaveBeenCalled();
      await act(async () => confirm.mock.calls[0][0].onConfirm());
      expect(mockDispatch).toHaveBeenCalledWith(POP);
      expect(addEntry).not.toHaveBeenCalled();
    });

    it('does not ask twice when the on-screen Back already asked', async () => {
      await toCritic();
      await fireEvent.changeText(letterField(), FIVE);
      await fireEvent.press(button('Back'));
      await act(async () => confirm.mock.calls[0][0].onConfirm());
      expect(mockBack).toHaveBeenCalled();
      // router.back() then meets the guard, which lets it through.
      await act(async () => guard().onPrevent({ data: { action: POP } }));
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(mockDispatch).toHaveBeenCalledWith(POP);
    });

    it('lets the screen go once the letter is saved', async () => {
      await toCritic();
      await fireEvent.changeText(letterField(), FIVE);
      await fireEvent.press(saveButton());
      expect(await screen.findByText(LETTER_COPY.savedTitle)).toBeTruthy();
      expect(guard().prevent).toBe(false);
    });
  });

  it('goes home when opened by a link with nothing under it', async () => {
    mockCanGoBack = false;
    await render(<LetterRoute />);
    await fireEvent.press(button('Back'));
    expect(mockReplace).toHaveBeenCalledWith('/journal');
  });
});

describe('the account', () => {
  it('starts the letter again when the account switches', async () => {
    await toCritic();
    await fireEvent.changeText(letterField(), FIVE);
    await act(async () => store.setState({ uid: 'u2' }));
    expect(screen.getByRole('header', { name: LETTER_COPY.kindHeading })).toBeTruthy();
    expect(screen.queryByLabelText(LETTER_COPY.letterLabel)).toBeNull();
  });
});

describe('the Firebase fallback', () => {
  it('says letters are not available, with only the way back', async () => {
    mockUseSupabase = false;
    await render(<LetterRoute />);
    expect(screen.getByText(LETTER_COPY.unavailable)).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });
});
