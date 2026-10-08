import React from 'react';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import type { StoreApi, UseBoundStore } from 'zustand';

import VisitRoute from '../../../../app/visit/[partId]';
import { useJournalStore } from '../../../store/journalStore';
import { createPartVisit, getPartDepthConsent } from '../../../supabase/journal';
import { APP_STANCE_NOTE } from '../../../data/appStance';
import { notifyDepthConsentChanged } from '../../../data/depthConsentChanged';
import { PART_STANCE_PICKER_ORDER } from '../../../data/partStances';
import { UNBLENDING_PROMPTS } from '../../../data/unblendingPrompts';
import { Colors } from '../../../design-tokens/colors';
import { FontFamilies, makeTypography } from '../../../design-tokens/typography';
import { VISIT_COPY } from '../visitCopy';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';
import { subscribeVisitSaved } from '../visitSaved';
import { CONSENT_ROW_LABEL } from '../../consent/consentToggleCopy';
import { COLLECTION_NOTE_COPY } from '../../consent/collectionNoteCopy';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';

// GOO-609: the Visit screen. One prompt for the part, an optional word and note, saved once under
// a key minted for the Visit. An exile's prompt waits on its go-deeper consent and is never shown
// without a grant, and nothing here reaches the microphone.

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockOpenReflect = jest.fn();
const mockBeginRecord = jest.fn();
let mockCanGoBack = true;
let mockUseSupabase = true;
let mockTextScale = 1;

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ partId: 'part-1' }),
  useRouter: () => ({ back: mockBack, replace: mockReplace, push: jest.fn(), canGoBack: () => mockCanGoBack }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return {
    useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette, mockTextScale) }),
  };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// A real zustand store in the journal store's place, so a session or account change inside act
// re-renders the screen as the app's store does. The real module pulls in supabase-js and Firebase.
jest.mock('../../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({})) };
});
jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../../supabase/journal', () => ({ createPartVisit: jest.fn(), getPartDepthConsent: jest.fn() }));
// beginRecord is here only so a test can prove nothing calls it.
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ openReflectRecord: mockOpenReflect, takeInFlight: false, beginRecord: mockBeginRecord }),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
// GOO-918: the collection gate, as the screen sees it. Granted unless a test says otherwise.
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
// The saved panel's crisis card (GOO-760) opens its links through Sentry-instrumented helpers,
// which this file's slim Sentry mock cannot load. Opening is the card's own test's concern.
jest.mock('../../../services/crisisResourceLink', () => ({ openCrisisResource: jest.fn() }));
jest.mock('../../../services/openExternalLink', () => ({
  createLinkTaps: () => ({ open: jest.fn(async () => 'system'), cancel: jest.fn() }),
}));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const createVisit = createPartVisit as jest.Mock;
const getConsent = getPartDepthConsent as jest.Mock;
const onSaved = jest.fn();

const promptText = (id: string) => UNBLENDING_PROMPTS.find((p) => p.id === id)!.text;
const MANAGER_PROMPT = promptText('unblend-manager-feel');
const EXILE_PROMPT = promptText('unblend-exile-hear');
const UNKNOWN_PROMPT = promptText('unblend-unknown-name');

const PLANNER = {
  id: 'part-1',
  name: 'The Planner',
  canonicalName: 'The Planner',
  roleCategory: 'manager',
  summary: 'Keeps the lists.',
};
const LITTLE_ONE = { ...PLANNER, name: 'The Little One', canonicalName: 'The Little One', roleCategory: 'exile' };

let now = 0;
let unsubscribe = () => {};

function mountStore(patch: Record<string, unknown> = {}) {
  store.setState(
    {
      uid: 'u1',
      sessionEpoch: 0,
      accountDataGeneration: 0,
      parts: [PLANNER],
      loadPart: jest.fn().mockResolvedValue(null),
      sessionIdentity: () => ({ uid: store.getState().uid, epoch: store.getState().sessionEpoch }),
      ...patch,
    },
    true,
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const saveButton = () => screen.getByRole('button', { name: VISIT_COPY.save });
const noteField = () => screen.getByLabelText(VISIT_COPY.noteLabel);
const radio = (word: string) => screen.getByRole('radio', { name: word });
const sentInputs = () => createVisit.mock.calls.map(([input]) => input);

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
  mockUseSupabase = true;
  mockTextScale = 1;
  mockGate.status = 'granted';
  now = Date.parse('2026-09-25T10:00:00.000Z');
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mountStore();
  // Reset, not only cleared: a test that fails early must not leave its queued answers to the next.
  getConsent.mockReset().mockResolvedValue('not_yet');
  createVisit.mockReset().mockResolvedValue('visit-1');
  unsubscribe = subscribeVisitSaved(onSaved);
});

afterEach(() => {
  unsubscribe();
  jest.restoreAllMocks();
});

describe('the prompt', () => {
  // The regression for the hang: a consent load that is not needed never settles (useKeyedLoad).
  it('asks a manager its own prompt at once, and reads no consent', async () => {
    await render(<VisitRoute />);

    expect(screen.getByRole('header', { name: MANAGER_PROMPT })).toBeTruthy();
    expect(screen.getByText('The Planner')).toBeTruthy();
    expect(screen.getByText(APP_STANCE_NOTE)).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: false });
    expect(getConsent).not.toHaveBeenCalled();
  });

  it('shows no exile text, nothing to answer and no working Save while an exile’s consent is read', async () => {
    const consent = deferred<string>();
    getConsent.mockReturnValue(consent.promise);
    mountStore({ parts: [LITTLE_ONE] });
    await render(<VisitRoute />);

    expect(getConsent).toHaveBeenCalledWith('part-1');
    expect(screen.queryByText(EXILE_PROMPT)).toBeNull();
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByLabelText(VISIT_COPY.noteLabel)).toBeNull();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });

    await act(async () => consent.resolve('granted'));
    expect(screen.getByRole('header', { name: EXILE_PROMPT })).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: false });
  });

  // The owner's call: no Visit without the grant, and not another role's prompt in its place.
  it.each([
    ['not yet given', () => getConsent.mockResolvedValue('not_yet')],
    ['revoked', () => getConsent.mockResolvedValue('revoked')],
    ['unreadable', () => getConsent.mockRejectedValue(new Error('offline'))],
  ])('says Visits are unavailable for an exile whose consent is %s', async (_label, arrange) => {
    arrange();
    mountStore({ parts: [LITTLE_ONE] });
    await render(<VisitRoute />);

    expect(await screen.findByText(VISIT_COPY.unavailableForPart)).toBeTruthy();
    expect(screen.queryByText(EXILE_PROMPT)).toBeNull();
    expect(screen.queryByText(UNKNOWN_PROMPT)).toBeNull();
    expect(screen.queryByRole('button', { name: VISIT_COPY.save })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.back }));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // Rows can move into the account under the same uid (GOO-523), consent included.
  it('keeps the question and the draft when the consent is read again under it', async () => {
    getConsent.mockResolvedValueOnce('granted').mockResolvedValueOnce('revoked');
    mountStore({ parts: [LITTLE_ONE] });
    await render(<VisitRoute />);
    await screen.findByText(EXILE_PROMPT);
    await fireEvent.changeText(noteField(), 'Still here.');

    await act(async () => store.setState({ accountDataGeneration: 1 }));

    expect(getConsent).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('header', { name: EXILE_PROMPT })).toBeTruthy();
    expect(screen.queryByText(VISIT_COPY.unavailableForPart)).toBeNull();
    expect(noteField().props.value).toBe('Still here.');
  });
});

// The part's go-deeper row writes after the screen read the consent (depthConsentChanged).
describe('a go-deeper change while the Visit is open', () => {
  const change = (partId: string, status: 'granted' | 'revoked') =>
    act(async () => notifyDepthConsentChanged({ partId, status }));

  beforeEach(() => {
    getConsent.mockResolvedValue('granted');
    mountStore({ parts: [LITTLE_ONE] });
  });

  it('takes the exile prompt away when going deeper is stopped before a save', async () => {
    await render(<VisitRoute />);
    await screen.findByText(EXILE_PROMPT);

    await change('part-1', 'revoked');

    expect(screen.getByText(VISIT_COPY.unavailableForPart)).toBeTruthy();
    expect(screen.queryByText(EXILE_PROMPT)).toBeNull();
    expect(screen.queryByRole('button', { name: VISIT_COPY.save })).toBeNull();
    expect(getConsent).toHaveBeenCalledTimes(1);
  });

  it('asks the exile prompt once going deeper is allowed', async () => {
    getConsent.mockResolvedValue('not_yet');
    await render(<VisitRoute />);
    await screen.findByText(VISIT_COPY.unavailableForPart);

    await change('part-1', 'granted');

    expect(screen.getByRole('header', { name: EXILE_PROMPT })).toBeTruthy();
  });

  // The retry resends what went out, and the server may already hold it.
  it('keeps the prompt of a Visit already sent', async () => {
    createVisit.mockRejectedValueOnce(new TypeError('Network request failed'));
    await render(<VisitRoute />);
    await screen.findByText(EXILE_PROMPT);
    await fireEvent.press(saveButton());
    await screen.findByText(VISIT_COPY.failedRetry);

    await change('part-1', 'revoked');

    expect(screen.getByRole('header', { name: EXILE_PROMPT })).toBeTruthy();
    expect(screen.getByRole('button', { name: VISIT_COPY.tryAgain })).toBeTruthy();
  });

  it('ignores a change to another part', async () => {
    await render(<VisitRoute />);
    await screen.findByText(EXILE_PROMPT);

    await change('part-2', 'revoked');

    expect(screen.getByRole('header', { name: EXILE_PROMPT })).toBeTruthy();
  });
});

describe('saving without the collection grant (GOO-918)', () => {
  it('shows the inline note, sends nothing and keeps the note; once granted, Save sends it', async () => {
    mockGate.status = 'missing';
    await render(<VisitRoute />);
    await fireEvent.changeText(noteField(), 'It wanted a rest.');
    expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy();
    await fireEvent.press(saveButton());
    expect(createVisit).not.toHaveBeenCalled();
    expect(noteField().props.value).toBe('It wanted a rest.');
    expect(noteField().props.editable).not.toBe(false);

    await fireEvent(screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection }), 'valueChange', true);
    expect(mockGate.grant).toHaveBeenCalledTimes(1);
    mockGate.status = 'granted';
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledTimes(1);
    expect(sentInputs()[0].note).toBe('It wanted a rest.');
  });

  it('says it could not check, and sends nothing, while the grant is unknown', async () => {
    mockGate.status = 'unknown';
    await render(<VisitRoute />);
    await fireEvent.press(saveButton());
    expect(screen.getByText(COLLECTION_NOTE_COPY.unknown)).toBeTruthy();
    expect(createVisit).not.toHaveBeenCalled();
  });

  it('keeps the Visit a draft when the creator refuses it for the grant', async () => {
    createVisit.mockRejectedValueOnce(new CollectionGrantRequiredError('missing'));
    await render(<VisitRoute />);
    await fireEvent.changeText(noteField(), 'It wanted a rest.');
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledTimes(1);
    expect(noteField().props.value).toBe('It wanted a rest.');
    expect(noteField().props.editable).not.toBe(false);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});

describe('saving', () => {
  it('saves an empty Visit: no word, no note, and a key minted when the Visit opened', async () => {
    const opened = now;
    await render(<VisitRoute />);
    now += 90_000;
    await fireEvent.press(saveButton());

    expect(createVisit).toHaveBeenCalledWith(
      {
        partId: 'part-1',
        promptId: 'unblend-manager-feel',
        startedAt: new Date(opened).toISOString(),
        completedAt: new Date(now).toISOString(),
        stance: null,
        note: null,
        clientKey: `visit:part-1:${opened}`,
      },
      'u1',
    );
    expect(await screen.findByText(VISIT_COPY.savedTitle)).toBeTruthy();
  });

  // GOO-377: one tone, alphabetical, so the words never read as a scale to climb.
  it('offers the five words alphabetically, none chosen, and clears a word tapped again', async () => {
    await render(<VisitRoute />);
    const words = screen.getAllByRole('radio').map((r) => r.props.accessibilityState);
    expect(words).toHaveLength(PART_STANCE_PICKER_ORDER.length);
    expect(words.every((state) => state.checked === false)).toBe(true);
    expect(PART_STANCE_PICKER_ORDER.map((word) => screen.getByText(word).props.children)).toEqual([
      'blended',
      'compassionate',
      'critical',
      'curious',
      'observing',
    ]);

    await fireEvent.press(radio('curious'));
    expect(radio('curious').props.accessibilityState).toMatchObject({ checked: true });
    expect(radio('curious').props.accessibilityHint).toBe(VISIT_COPY.stanceClearHint);
    expect(radio('observing').props.accessibilityHint).toBeUndefined();
    await fireEvent.press(radio('curious'));
    expect(radio('curious').props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(radio('observing'));
    await fireEvent.changeText(noteField(), '  It softened.\n');
    await fireEvent.press(saveButton());

    expect(sentInputs()[0]).toMatchObject({ stance: 'observing', note: 'It softened.' });
  });

  // Both taps land before the screen renders the saving state, so only the busy ref stops the
  // second.
  it('makes one call for two fast taps', async () => {
    createVisit.mockReturnValue(new Promise(() => {}));
    await render(<VisitRoute />);
    const save = saveButton();
    await act(async () => {
      void fireEvent.press(save);
      void fireEvent.press(save);
    });

    expect(createVisit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: VISIT_COPY.saving }).props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });
  });

  // The words, Save and the way back follow the in-app text size, as the prompt and note do.
  it('sizes the words, Save and the way back with the in-app text size', async () => {
    mockTextScale = 1.15;
    const scaled = makeTypography(Colors, 1.15);
    const styleOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style);
    createVisit.mockRejectedValueOnce(new Error('invalid_visit_stance [code=22023]'));
    await render(<VisitRoute />);

    expect(styleOf('curious')).toMatchObject({ fontSize: scaled.callout.fontSize, fontFamily: FontFamilies.sansBold });
    expect(styleOf(VISIT_COPY.save)).toMatchObject({ fontSize: scaled.headline.fontSize, fontFamily: FontFamilies.sansBold });
    expect(styleOf(VISIT_COPY.back)).toMatchObject({ fontSize: scaled.subheadline.fontSize });
    await fireEvent.press(saveButton());
    await screen.findByText(VISIT_COPY.failedRejected);
    expect(styleOf(VISIT_COPY.backToPart)).toMatchObject({
      fontSize: scaled.subheadline.fontSize,
      fontFamily: FontFamilies.sansBold,
    });
  });
});

describe('a failed save', () => {
  // create_visit answers a key it has seen before it checks anything else, so an edited retry
  // could show words the server never stored.
  it('locks what was sent and sends it again unchanged', async () => {
    const failure = new TypeError('Network request failed');
    createVisit.mockRejectedValueOnce(failure).mockResolvedValueOnce('visit-1');
    await render(<VisitRoute />);
    await fireEvent.press(radio('curious'));
    await fireEvent.changeText(noteField(), 'It wanted a rest.');
    await fireEvent.press(saveButton());

    expect(await screen.findByText(VISIT_COPY.failedRetry)).toBeTruthy();
    expect(noteField().props.editable).toBe(false);
    expect(radio('curious').props.accessibilityState).toMatchObject({ checked: true, disabled: true });
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { flow: 'visit.save' } });

    now += 60_000;
    await fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.tryAgain }));

    const [first, second] = sentInputs();
    expect(second).toEqual(first);
    expect(createVisit.mock.calls[1][1]).toBe('u1');
    expect(await screen.findByText(VISIT_COPY.savedTitle)).toBeTruthy();
  });

  // A clock refusal proves nothing is stored under the key, so only it may re-time the Visit.
  it('gives a clock refusal new times under the same key', async () => {
    createVisit.mockRejectedValueOnce(new Error('invalid_visit_times [code=22023]')).mockResolvedValueOnce('visit-1');
    await render(<VisitRoute />);
    await fireEvent.changeText(noteField(), 'Quiet today.');
    now += 60_000;
    await fireEvent.press(saveButton());
    expect(await screen.findByText(VISIT_COPY.failedClock)).toBeTruthy();

    now += 60_000;
    await fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.tryAgain }));

    const [first, second] = sentInputs();
    expect(second).toEqual({ ...first, completedAt: new Date(now).toISOString() });
    expect(second.completedAt).not.toBe(first.completedAt);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  // VoiceOver has no live region, so iOS speaks the line; TalkBack reads the line's own region.
  it('speaks why a save failed on iOS, once for each failure', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const retried = deferred<string>();
    createVisit.mockRejectedValueOnce(new TypeError('Network request failed')).mockReturnValueOnce(retried.promise);
    await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    const line = await screen.findByText(VISIT_COPY.failedRetry);
    expect(line.props.accessibilityLiveRegion).toBe('polite');
    expect(announce.mock.calls).toEqual([[VISIT_COPY.failedRetry]]);

    await fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.tryAgain }));
    expect(screen.queryByText(VISIT_COPY.failedRetry)).toBeNull();
    await act(async () => retried.reject(new TypeError('Network request failed')));
    expect(screen.getByText(VISIT_COPY.failedRetry)).toBeTruthy();
    expect(announce.mock.calls).toEqual([[VISIT_COPY.failedRetry], [VISIT_COPY.failedRetry]]);
  });

  it('leaves the failure to the line’s live region on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    createVisit.mockRejectedValueOnce(new Error('processing_withdrawn [code=P0001]'));
    await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    const line = await screen.findByText(VISIT_COPY.failedWithdrawn);
    expect(line.props).toMatchObject({ accessibilityRole: 'alert', accessibilityLiveRegion: 'polite' });
    expect(announce).not.toHaveBeenCalled();
  });

  it('treats a word the server refuses as final, and reports it', async () => {
    const refusal = new Error('invalid_visit_stance [code=22023]');
    createVisit.mockRejectedValueOnce(refusal);
    await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    expect(await screen.findByText(VISIT_COPY.failedRejected)).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: VISIT_COPY.backToPart })).toBeTruthy();
    expect(Sentry.captureException).toHaveBeenCalledWith(refusal, { tags: { flow: 'visit.save' } });
  });

  it.each([
    ['back', true, () => expect(mockBack).toHaveBeenCalledTimes(1)],
    [
      'to the part when there is no history',
      false,
      () => expect(mockReplace).toHaveBeenCalledWith({ pathname: '/part/[id]', params: { id: 'part-1' } }),
    ],
  ])('says so when processing is withdrawn, and leads %s', async (_label, canGoBack, expectWayBack) => {
    mockCanGoBack = canGoBack;
    createVisit.mockRejectedValueOnce(new Error('processing_withdrawn [code=P0001]'));
    await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    expect(await screen.findByText(VISIT_COPY.failedWithdrawn)).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(Sentry.captureException).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.backToPart }));
    expectWayBack();
  });
});

// GOO-760: a Visit note is free text, and the exile prompt asks what a younger part needs you
// to hear, so it gets the same reviewed crisis resources an entry does.
describe('crisis resources for a saved Visit', () => {
  async function saveNote(note: string) {
    await render(<VisitRoute />);
    if (note) await fireEvent.changeText(noteField(), note);
    await fireEvent.press(saveButton());
    await screen.findByRole('header', { name: VISIT_COPY.savedTitle });
  }

  it('shows them on the saved panel when the note reads as crisis', async () => {
    await saveNote('Honestly I dont want to be here anymore.');
    expect(screen.getByRole('header', { name: CRISIS_RESOURCES.heading })).toBeTruthy();
  });

  it('shows them once the note is sent, even when the save fails', async () => {
    // Offline, or refused: the words were still written, so the resources should not wait on
    // the network.
    createVisit.mockRejectedValue(new TypeError('Network request failed'));
    await render(<VisitRoute />);
    await fireEvent.changeText(noteField(), 'Honestly I dont want to be here anymore.');
    expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
    await fireEvent.press(saveButton());

    expect(await screen.findByText(VISIT_COPY.failedRetry)).toBeTruthy();
    expect(screen.getByRole('header', { name: CRISIS_RESOURCES.heading })).toBeTruthy();
  });

  it.each([
    ['an ordinary note', 'It wanted a rest.'],
    ['a benign idiom', 'I take my life for granted some days.'],
    ['no note', ''],
  ])('shows none for %s', async (_case, note) => {
    await saveNote(note);
    expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
  });
});

describe('a saved Visit', () => {
  it('is announced once, shows on the part, offers Reflect, and never starts a recording', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await render(<VisitRoute />);
    await fireEvent.changeText(noteField(), 'Thank you.');
    await fireEvent.press(saveButton());

    expect(await screen.findByRole('header', { name: VISIT_COPY.savedTitle })).toBeTruthy();
    expect(screen.getByText(VISIT_COPY.savedBody)).toBeTruthy();
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(VISIT_COPY.savedTitle);
    // The saved panel replaces the answers and the Save button.
    expect(screen.queryByRole('button', { name: VISIT_COPY.save })).toBeNull();
    expect(screen.queryByLabelText(VISIT_COPY.noteLabel)).toBeNull();
    const [sent] = sentInputs();
    expect(onSaved).toHaveBeenCalledWith({
      id: 'visit-1',
      partId: 'part-1',
      promptId: 'unblend-manager-feel',
      stance: null,
      note: 'Thank you.',
      startedAt: sent.startedAt,
      completedAt: sent.completedAt,
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Reflect on The Planner' }));
    expect(mockOpenReflect).toHaveBeenCalledWith({ kind: 'part', id: 'part-1', name: 'The Planner', summary: 'Keeps the lists.' });
    expect(mockBeginRecord).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.backToPart }));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

describe('the account', () => {
  it('drops a save that lands after the session moved', async () => {
    const answer = deferred<string>();
    createVisit.mockReturnValue(answer.promise);
    await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    await act(async () => store.setState({ sessionEpoch: 1 }));
    await act(async () => answer.resolve('visit-1'));

    expect(screen.queryByText(VISIT_COPY.savedTitle)).toBeNull();
    expect(screen.getByText(VISIT_COPY.failedAccount)).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });

  // The Visit is stored even though the user left, and there is no delete: without it part detail
  // shows no Visit, and they may save it again.
  it('still tells part detail about a save that lands after the screen closed', async () => {
    const answer = deferred<string>();
    createVisit.mockReturnValue(answer.promise);
    const view = await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    await view.unmount();
    await act(async () => answer.resolve('visit-1'));

    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'visit-1', partId: 'part-1' }));
  });

  it('drops a save that lands after the screen closed and the session moved', async () => {
    const answer = deferred<string>();
    createVisit.mockReturnValue(answer.promise);
    const view = await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    await view.unmount();
    await act(async () => store.setState({ sessionEpoch: 1 }));
    await act(async () => answer.resolve('visit-1'));

    expect(onSaved).not.toHaveBeenCalled();
  });

  it('still reports a save that fails after the screen closed', async () => {
    const refusal = new Error('invalid_visit_stance [code=22023]');
    const answer = deferred<string>();
    createVisit.mockReturnValue(answer.promise);
    const view = await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    await view.unmount();
    await act(async () => answer.reject(refusal));

    expect(Sentry.captureException).toHaveBeenCalledWith(refusal, { tags: { flow: 'visit.save' } });
  });

  // A claimed account keeps the Visits it took over, so the old key could answer a new note with
  // an earlier Visit's id (PR 1 review).
  it('starts the Visit again for another account, with a new key', async () => {
    const opened = now;
    await render(<VisitRoute />);
    await fireEvent.press(radio('curious'));
    await fireEvent.changeText(noteField(), 'Written for the first account.');

    now += 5_000;
    await act(async () => store.setState({ uid: 'u2', sessionEpoch: 1 }));

    expect(noteField().props.value).toBe('');
    expect(radio('curious').props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledWith(
      expect.objectContaining({ clientKey: `visit:part-1:${now}`, stance: null, note: null }),
      'u2',
    );
    expect(sentInputs()[0].clientKey).not.toBe(`visit:part-1:${opened}`);
  });

  it('leaves the new account’s Visit alone when the old account’s save lands', async () => {
    const answer = deferred<string>();
    createVisit.mockReturnValueOnce(answer.promise);
    await render(<VisitRoute />);
    await fireEvent.press(saveButton());

    await act(async () => store.setState({ uid: 'u2', sessionEpoch: 1 }));
    await act(async () => answer.resolve('visit-1'));

    expect(screen.queryByText(VISIT_COPY.savedTitle)).toBeNull();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: false });
    expect(onSaved).not.toHaveBeenCalled();
  });

  // Only the first account is the store hydrating: after a sign-out, the sign-in is a switch too.
  it('starts the Visit again at a sign-out and again at the sign-in after it', async () => {
    await render(<VisitRoute />);
    await fireEvent.changeText(noteField(), 'Written for the first account.');

    await act(async () => store.setState({ uid: null, sessionEpoch: 1 }));
    expect(noteField().props.value).toBe('');
    await fireEvent.changeText(noteField(), 'Written while signed out.');

    now += 5_000;
    await act(async () => store.setState({ uid: 'u2', sessionEpoch: 2 }));

    expect(noteField().props.value).toBe('');
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledWith(expect.objectContaining({ clientKey: `visit:part-1:${now}`, note: null }), 'u2');
  });

  it('keeps the draft when the first account arrives: the store hydrating is not a switch', async () => {
    mountStore({ uid: null });
    await render(<VisitRoute />);
    await fireEvent.changeText(noteField(), 'Before the account loaded.');

    await act(async () => store.setState({ uid: 'u1', sessionEpoch: 1 }));

    expect(noteField().props.value).toBe('Before the account loaded.');
  });
});

describe('the part', () => {
  it('loads a part the store does not hold, and loads it again when rows move in, without a blink', async () => {
    const first = deferred<typeof PLANNER>();
    const loadPart = jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(new Promise(() => {}));
    mountStore({ parts: [], loadPart });
    await render(<VisitRoute />);
    expect(screen.getAllByLabelText('Loading').length).toBeGreaterThan(0);
    expect(loadPart).toHaveBeenCalledWith('part-1');

    await act(async () => first.resolve(PLANNER));
    expect(screen.getByText(MANAGER_PROMPT)).toBeTruthy();
    await fireEvent.changeText(noteField(), 'Mid-thought.');
    await act(async () => store.setState({ accountDataGeneration: 1 }));

    // The reload is still in flight, and the Visit stays as it was meanwhile.
    expect(loadPart).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(noteField().props.value).toBe('Mid-thought.');
  });

  it('shows a failed load with Retry, and a part that is gone as not found', async () => {
    const loadPart = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null);
    mountStore({ parts: [], loadPart });
    await render(<VisitRoute />);

    expect(await screen.findByText(VISIT_COPY.partLoadError)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText(VISIT_COPY.partNotFound)).toBeTruthy();
    expect(loadPart).toHaveBeenCalledTimes(2);
  });

  // A parts reload can evict it, and a merge can take it away: the save says so, rather than the
  // note vanishing with the part.
  it('keeps a Visit in progress when its part leaves the store', async () => {
    createVisit.mockRejectedValueOnce(new Error('part_not_found [code=P0002]'));
    await render(<VisitRoute />);
    await fireEvent.changeText(noteField(), 'Half a thought.');

    await act(async () => store.setState({ parts: [] }));

    expect(noteField().props.value).toBe('Half a thought.');
    await fireEvent.press(saveButton());
    expect(await screen.findByText(VISIT_COPY.failedPartGone)).toBeTruthy();
  });
});

// The Firebase fallback has no Visit RPCs.
it('says Visits are not available yet without Supabase, and calls nothing', async () => {
  mockUseSupabase = false;
  const loadPart = jest.fn();
  mountStore({ parts: [], loadPart });
  await render(<VisitRoute />);

  expect(screen.getByText(VISIT_COPY.unavailable)).toBeTruthy();
  expect(screen.queryByRole('button', { name: VISIT_COPY.save })).toBeNull();
  expect(loadPart).not.toHaveBeenCalled();
  expect(getConsent).not.toHaveBeenCalled();
  expect(createVisit).not.toHaveBeenCalled();
});
