import React from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import type { StoreApi, UseBoundStore } from 'zustand';

import SelfFindingRoute from '../../../../app/self-finding';
import { useJournalStore } from '../../../store/journalStore';
import { createSelfFindingVisit, listSelfFindingVisits } from '../../../supabase/journal';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';
import { formatEntryDate } from '../../journal/journalEntrySelectors';
import { SELF_FINDING_COPY } from '../selfFindingCopy';
import { selfFindingPromptAt, selfFindingStartOffset } from '../selfFindingDraft';
import { CONSENT_ROW_LABEL } from '../../consent/consentToggleCopy';
import { COLLECTION_NOTE_COPY } from '../../consent/collectionNoteCopy';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';

// GOO-706: the self-finding practice. One question at a time, then an optional word and note,
// saved once as a self_finding Visit with no part. Nothing is written before Save.

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
let mockUseSupabase = true;

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace, push: jest.fn(), canGoBack: () => mockCanGoBack }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette, 1) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// A real zustand store in the journal store's place, so a session or account change inside act
// re-renders the screen as the app's store does.
jest.mock('../../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({})) };
});
jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../../supabase/journal', () => ({ createSelfFindingVisit: jest.fn(), listSelfFindingVisits: jest.fn() }));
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
jest.mock('../../../services/crisisResourceLink', () => ({ openCrisisResource: jest.fn() }));
jest.mock('../../../services/openExternalLink', () => ({
  createLinkTaps: () => ({ open: jest.fn(async () => 'system'), cancel: jest.fn() }),
}));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const createVisit = createSelfFindingVisit as jest.Mock;
const listVisits = listSelfFindingVisits as jest.Mock;

const OPENED = Date.parse('2026-09-25T10:00:00.000Z');
const firstPrompt = () => selfFindingPromptAt(selfFindingStartOffset(OPENED), 0);
const secondPrompt = () => selfFindingPromptAt(selfFindingStartOffset(OPENED), 1);
const CRISIS_NOTE = 'Honestly I dont want to be here anymore.';

let now = OPENED;

function mountStore(patch: Record<string, unknown> = {}) {
  store.setState(
    {
      uid: 'u1',
      sessionEpoch: 0,
      accountDataGeneration: 0,
      parts: [],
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

const button = (name: string) => screen.getByRole('button', { name });
const saveButton = () => button(SELF_FINDING_COPY.save);
const noteField = () => screen.getByLabelText(SELF_FINDING_COPY.noteLabel);
const radio = (word: string) => screen.getByRole('radio', { name: word });
const sentInputs = () => createVisit.mock.calls.map(([input]) => input);

async function openAndClose() {
  await render(<SelfFindingRoute />);
  await fireEvent.press(button(SELF_FINDING_COPY.done));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
  mockUseSupabase = true;
  mockGate.status = 'granted';
  now = OPENED;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mountStore();
  createVisit.mockReset().mockResolvedValue('s1');
  listVisits.mockReset().mockResolvedValue({ status: 'listed', rows: [] });
});

afterEach(() => jest.restoreAllMocks());

describe('saving without the collection grant (GOO-918)', () => {
  it('shows the inline note, sends nothing and keeps the note; once granted, Save sends it', async () => {
    mockGate.status = 'missing';
    await openAndClose();
    await fireEvent.changeText(noteField(), 'Slower breath.');
    expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy();
    await fireEvent.press(saveButton());
    expect(createVisit).not.toHaveBeenCalled();
    expect(noteField().props.value).toBe('Slower breath.');

    await fireEvent(screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection }), 'valueChange', true);
    expect(mockGate.grant).toHaveBeenCalledTimes(1);
    mockGate.status = 'granted';
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledTimes(1);
    expect(sentInputs()[0].note).toBe('Slower breath.');
  });

  it('says it could not check, and sends nothing, while the grant is unknown', async () => {
    mockGate.status = 'unknown';
    await openAndClose();
    await fireEvent.press(saveButton());
    expect(screen.getByText(COLLECTION_NOTE_COPY.unknown)).toBeTruthy();
    expect(createVisit).not.toHaveBeenCalled();
  });

  it('keeps the practice a draft when the creator refuses it for the grant', async () => {
    createVisit.mockRejectedValueOnce(new CollectionGrantRequiredError('missing'));
    await openAndClose();
    await fireEvent.changeText(noteField(), 'Slower breath.');
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledTimes(1);
    expect(noteField().props.value).toBe('Slower breath.');
    expect(noteField().props.editable).not.toBe(false);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});

describe('the start', () => {
  it('opens on its intro and one question, with nothing to save yet', async () => {
    await render(<SelfFindingRoute />);

    expect(screen.getByText(SELF_FINDING_COPY.intro)).toBeTruthy();
    expect(screen.getByRole('header', { name: firstPrompt().text })).toBeTruthy();
    expect(screen.queryByRole('button', { name: SELF_FINDING_COPY.save })).toBeNull();
    expect(screen.queryByLabelText(SELF_FINDING_COPY.noteLabel)).toBeNull();
  });

  it('shows another question for "Another prompt"', async () => {
    await render(<SelfFindingRoute />);
    await fireEvent.press(button(SELF_FINDING_COPY.anotherPrompt));

    expect(screen.getByRole('header', { name: secondPrompt().text })).toBeTruthy();
    expect(screen.queryByText(firstPrompt().text)).toBeNull();
  });

  it('lists recent practices as a date and a word, and nothing that counts them', async () => {
    listVisits.mockResolvedValue({
      status: 'listed',
      rows: [
        { id: 's2', promptId: 'kindness', label: 'mixed', note: 'Private.', startedAt: '', completedAt: '2026-09-24T10:00:00Z' },
        { id: 's1', promptId: 'body-settle', label: null, note: null, startedAt: '', completedAt: '2026-09-23T10:00:00Z' },
      ],
    });
    await render(<SelfFindingRoute />);

    expect(await screen.findByText(SELF_FINDING_COPY.recentTitle)).toBeTruthy();
    expect(listVisits).toHaveBeenCalledWith(5);
    const date = (iso: string) => formatEntryDate(new Date(Date.parse(iso))).date;
    expect(screen.getByLabelText(`Practice on ${date('2026-09-24T10:00:00Z')}. You chose mixed.`)).toBeTruthy();
    expect(screen.getByLabelText(`Practice on ${date('2026-09-23T10:00:00Z')}.`)).toBeTruthy();
    expect(screen.getByText('mixed')).toBeTruthy();
    expect(screen.queryByText('Private.')).toBeNull();
    const texts = screen.queryAllByText(/\S/).map((node) => String(node.props.children));
    expect(texts.join(' ')).not.toMatch(/\b\d+\s+(practices?|times?|days?)\b|streak|total/i);
  });

  it('shows nothing for no recent practices', async () => {
    await render(<SelfFindingRoute />);
    await act(async () => {});

    expect(screen.queryByText(SELF_FINDING_COPY.recentTitle)).toBeNull();
  });

  // A server without list_visits' kind filter (20260926000011 not applied): hidden, not wrong.
  it('hides the recent practices when the server cannot list them by kind, and still saves', async () => {
    listVisits.mockResolvedValue({ status: 'unavailable' });
    await openAndClose();
    await act(async () => {});

    expect(screen.queryByText(SELF_FINDING_COPY.recentTitle)).toBeNull();
    expect(screen.queryByText(SELF_FINDING_COPY.recentLoadError)).toBeNull();
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('header', { name: SELF_FINDING_COPY.savedTitle })).toBeTruthy();
  });

  it('says so when the recent practices fail to load, and loads them again on Retry', async () => {
    listVisits.mockRejectedValueOnce(new Error('offline'));
    await render(<SelfFindingRoute />);

    expect(await screen.findByText(SELF_FINDING_COPY.recentLoadError)).toBeTruthy();
    await fireEvent.press(button('Retry'));
    expect(listVisits).toHaveBeenCalledTimes(2);
  });

  // Rows can move into the account under the same uid (GOO-523).
  it('reads the recent practices again when rows move in', async () => {
    await render(<SelfFindingRoute />);
    await act(async () => store.setState({ accountDataGeneration: 1 }));

    expect(listVisits).toHaveBeenCalledTimes(2);
  });
});

describe('leaving', () => {
  it.each([
    ['at the question', async () => {}],
    ['while closing, with words written', async () => {
      await fireEvent.press(button(SELF_FINDING_COPY.done));
      await fireEvent.press(radio('calm'));
      await fireEvent.changeText(noteField(), 'Not kept.');
    }],
  ])('writes nothing when the user goes back %s', async (_when, arrange) => {
    await render(<SelfFindingRoute />);
    await arrange();

    await fireEvent.press(button('Back'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(createVisit).not.toHaveBeenCalled();
  });

  it('goes home when there is no screen under it', async () => {
    mockCanGoBack = false;
    await render(<SelfFindingRoute />);
    await fireEvent.press(button('Back'));

    expect(mockReplace).toHaveBeenCalledWith('/journal');
  });
});

describe('saving', () => {
  it('saves one self-finding practice: no part, the prompt it closed on, the word and the note', async () => {
    await render(<SelfFindingRoute />);
    await fireEvent.press(button(SELF_FINDING_COPY.anotherPrompt));
    await fireEvent.press(button(SELF_FINDING_COPY.done));

    // The question stays, without the intro or a way to change it.
    expect(screen.getByRole('header', { name: secondPrompt().text })).toBeTruthy();
    expect(screen.queryByText(SELF_FINDING_COPY.intro)).toBeNull();
    expect(screen.queryByRole('button', { name: SELF_FINDING_COPY.anotherPrompt })).toBeNull();

    await fireEvent.press(radio('curiosity'));
    await fireEvent.changeText(noteField(), '  Slower breath.\n');
    now += 120_000;
    await fireEvent.press(saveButton());

    expect(createVisit).toHaveBeenCalledTimes(1);
    expect(createVisit).toHaveBeenCalledWith(
      {
        promptId: secondPrompt().id,
        startedAt: new Date(OPENED).toISOString(),
        completedAt: new Date(now).toISOString(),
        label: 'curiosity',
        note: 'Slower breath.',
        clientKey: `self-finding:${OPENED}`,
      },
      'u1',
    );
    expect(await screen.findByRole('header', { name: SELF_FINDING_COPY.savedTitle })).toBeTruthy();
  });

  it('saves a bare practice with no word and no note', async () => {
    await openAndClose();
    await fireEvent.press(saveButton());

    expect(sentInputs()[0]).toMatchObject({ promptId: firstPrompt().id, label: null, note: null });
  });

  it('offers the three words, none chosen, one at a time, and clears a word tapped again', async () => {
    await openAndClose();
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityState.checked)).toEqual([false, false, false]);
    expect(['curiosity', 'calm', 'mixed'].map((word) => radio(word))).toHaveLength(3);

    await fireEvent.press(radio('calm'));
    expect(radio('calm').props.accessibilityState).toMatchObject({ checked: true });
    expect(radio('calm').props.accessibilityHint).toBe(SELF_FINDING_COPY.labelClearHint);
    await fireEvent.press(radio('mixed'));
    expect(radio('calm').props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(radio('mixed'));
    expect(radio('mixed').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('makes one call for two fast taps', async () => {
    createVisit.mockReturnValue(new Promise(() => {}));
    await openAndClose();
    const save = saveButton();
    await act(async () => {
      void fireEvent.press(save);
      void fireEvent.press(save);
    });

    expect(createVisit).toHaveBeenCalledTimes(1);
    expect(button(SELF_FINDING_COPY.saving).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  });

  it('is announced once saved, and leads back home', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await openAndClose();
    await fireEvent.press(saveButton());

    expect(await screen.findByText(SELF_FINDING_COPY.savedBody)).toBeTruthy();
    expect(announce).toHaveBeenCalledWith(SELF_FINDING_COPY.savedTitle);
    expect(screen.queryByRole('button', { name: SELF_FINDING_COPY.save })).toBeNull();
    await fireEvent.press(button(SELF_FINDING_COPY.backHome));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

// GOO-707: after a saved practice, an optional Visit with a part. Nothing is chosen for the user,
// no exile is offered (the practice read no consent), and "Back home" stays the way out.
describe('the Visit offer', () => {
  const PARTS = [
    { id: 'p-planner', name: 'The Planner', canonicalName: 'the_planner', roleCategory: 'manager', lastSeen: new Date('2026-09-20') },
    { id: 'p-kid', name: 'The Kid', canonicalName: 'the_kid', roleCategory: 'exile', lastSeen: new Date('2026-09-25') },
    { id: 'p-joker', name: 'The Joker', canonicalName: 'the_joker', roleCategory: 'protector', lastSeen: new Date('2026-09-24') },
  ];

  it('offers a Visit with the parts a Visit can ask without consent, newest first, never an exile', async () => {
    mountStore({ parts: PARTS });
    await openAndClose();
    await fireEvent.press(saveButton());

    expect(await screen.findByRole('header', { name: SELF_FINDING_COPY.handoffTitle })).toBeTruthy();
    const offered = screen.getAllByRole('button', { name: /^Visit / }).map((b) => b.props.accessibilityLabel);
    expect(offered).toEqual(['Visit The Joker', 'Visit The Planner']);
    expect(screen.queryByRole('button', { name: 'Visit The Kid' })).toBeNull();
  });

  it('opens the chosen part’s Visit in place of the saved practice', async () => {
    mountStore({ parts: PARTS });
    await openAndClose();
    await fireEvent.press(saveButton());

    await fireEvent.press(await screen.findByRole('button', { name: 'Visit The Planner' }));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/visit/[partId]', params: { partId: 'p-planner' } });
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('leaves the practice alone for "Back home": the offer is never a step to take', async () => {
    mountStore({ parts: PARTS });
    await openAndClose();
    await fireEvent.press(saveButton());

    await fireEvent.press(await screen.findByRole('button', { name: SELF_FINDING_COPY.backHome }));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('offers nothing when there is no part to visit', async () => {
    mountStore({ parts: [PARTS[1]] });
    await openAndClose();
    await fireEvent.press(saveButton());

    await screen.findByRole('header', { name: SELF_FINDING_COPY.savedTitle });
    expect(screen.queryByText(SELF_FINDING_COPY.handoffTitle)).toBeNull();
  });

  it('offers no Visit after a crisis note, only the resources', async () => {
    mountStore({ parts: PARTS });
    await openAndClose();
    await fireEvent.changeText(noteField(), CRISIS_NOTE);
    await fireEvent.press(saveButton());

    await screen.findByRole('header', { name: SELF_FINDING_COPY.savedTitle });
    expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    expect(screen.queryByText(SELF_FINDING_COPY.handoffTitle)).toBeNull();
  });
});

describe('a failed save', () => {
  it('locks what was sent, reports it, and sends it again unchanged', async () => {
    const failure = new TypeError('Network request failed');
    createVisit.mockRejectedValueOnce(failure).mockResolvedValueOnce('s1');
    await openAndClose();
    await fireEvent.press(radio('calm'));
    await fireEvent.changeText(noteField(), 'Quieter now.');
    await fireEvent.press(saveButton());

    expect(await screen.findByText(SELF_FINDING_COPY.failedRetry)).toBeTruthy();
    expect(noteField().props.editable).toBe(false);
    expect(radio('calm').props.accessibilityState).toMatchObject({ checked: true, disabled: true });
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { flow: 'self_finding.save' } });

    now += 60_000;
    await fireEvent.press(button(SELF_FINDING_COPY.tryAgain));

    const [first, second] = sentInputs();
    expect(second).toEqual(first);
    expect(createVisit.mock.calls[1][1]).toBe('u1');
    expect(await screen.findByText(SELF_FINDING_COPY.savedTitle)).toBeTruthy();
  });

  it('gives a clock refusal new times under the same key', async () => {
    createVisit.mockRejectedValueOnce(new Error('invalid_visit_times [code=22023]')).mockResolvedValueOnce('s1');
    await openAndClose();
    await fireEvent.press(saveButton());
    expect(await screen.findByText(SELF_FINDING_COPY.failedClock)).toBeTruthy();

    now += 60_000;
    await fireEvent.press(button(SELF_FINDING_COPY.tryAgain));

    const [first, second] = sentInputs();
    expect(second).toEqual({ ...first, completedAt: new Date(now).toISOString() });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('speaks why a save failed on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    createVisit.mockRejectedValueOnce(new TypeError('Network request failed'));
    await openAndClose();
    await fireEvent.press(saveButton());

    const line = await screen.findByText(SELF_FINDING_COPY.failedRetry);
    expect(line.props).toMatchObject({ accessibilityRole: 'alert', accessibilityLiveRegion: 'polite' });
    expect(announce.mock.calls).toEqual([[SELF_FINDING_COPY.failedRetry]]);
  });

  it('leaves the failure to the line’s live region on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    createVisit.mockRejectedValueOnce(new TypeError('Network request failed'));
    await openAndClose();
    await fireEvent.press(saveButton());

    expect(await screen.findByText(SELF_FINDING_COPY.failedRetry)).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
  });

  it('says so when processing is withdrawn, and offers the way home instead of a retry', async () => {
    mockCanGoBack = false;
    createVisit.mockRejectedValueOnce(new Error('processing_withdrawn [code=P0001]'));
    await openAndClose();
    await fireEvent.press(saveButton());

    expect(await screen.findByText(SELF_FINDING_COPY.failedWithdrawn)).toBeTruthy();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button(SELF_FINDING_COPY.backHome));
    expect(mockReplace).toHaveBeenCalledWith('/journal');
  });

  it('still reports a save that fails after the screen closed', async () => {
    const refusal = new Error('invalid_visit_shape [code=22023]');
    const answer = deferred<string>();
    createVisit.mockReturnValue(answer.promise);
    const view = await render(<SelfFindingRoute />);
    await fireEvent.press(button(SELF_FINDING_COPY.done));
    await fireEvent.press(saveButton());

    await view.unmount();
    await act(async () => answer.reject(refusal));

    expect(Sentry.captureException).toHaveBeenCalledWith(refusal, { tags: { flow: 'self_finding.save' } });
  });

  it('sets nothing when a save lands after the screen closed', async () => {
    const answer = deferred<string>();
    createVisit.mockReturnValue(answer.promise);
    const view = await render(<SelfFindingRoute />);
    await fireEvent.press(button(SELF_FINDING_COPY.done));
    await fireEvent.press(saveButton());

    await view.unmount();
    await act(async () => answer.resolve('s1'));

    expect(createVisit).toHaveBeenCalledTimes(1);
  });
});

// GOO-760: the note is free text, so it gets the reviewed crisis resources an entry does.
describe('crisis resources', () => {
  it('show once a crisis note is sent, even when the save fails', async () => {
    createVisit.mockRejectedValue(new TypeError('Network request failed'));
    await openAndClose();
    await fireEvent.changeText(noteField(), CRISIS_NOTE);
    expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
    await fireEvent.press(saveButton());

    expect(await screen.findByText(SELF_FINDING_COPY.failedRetry)).toBeTruthy();
    expect(screen.getByRole('header', { name: CRISIS_RESOURCES.heading })).toBeTruthy();
  });

  it('show on the saved panel for a crisis note', async () => {
    await openAndClose();
    await fireEvent.changeText(noteField(), CRISIS_NOTE);
    await fireEvent.press(saveButton());

    await screen.findByRole('header', { name: SELF_FINDING_COPY.savedTitle });
    expect(screen.getAllByRole('header', { name: CRISIS_RESOURCES.heading })).toHaveLength(1);
  });

  it('do not show for an ordinary note', async () => {
    await openAndClose();
    await fireEvent.changeText(noteField(), 'A little softer.');
    await fireEvent.press(saveButton());

    await screen.findByRole('header', { name: SELF_FINDING_COPY.savedTitle });
    expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
  });
});

describe('the account', () => {
  it('drops a save that lands after the session moved', async () => {
    const answer = deferred<string>();
    createVisit.mockReturnValue(answer.promise);
    await openAndClose();
    await fireEvent.press(saveButton());

    await act(async () => store.setState({ sessionEpoch: 1 }));
    await act(async () => answer.resolve('s1'));

    expect(screen.queryByText(SELF_FINDING_COPY.savedTitle)).toBeNull();
    expect(screen.getByText(SELF_FINDING_COPY.failedAccount)).toBeTruthy();
  });

  it('calls a failure after the session moved an account change', async () => {
    const answer = deferred<string>();
    createVisit.mockReturnValue(answer.promise);
    await openAndClose();
    await fireEvent.press(saveButton());

    await act(async () => store.setState({ sessionEpoch: 1 }));
    await act(async () => answer.reject(new TypeError('Network request failed')));

    expect(screen.getByText(SELF_FINDING_COPY.failedAccount)).toBeTruthy();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  // A claimed account keeps the Visits it took over, so the old key could answer a new practice
  // with an earlier one's id.
  it('starts the practice again for another account, with a new key', async () => {
    await openAndClose();
    await fireEvent.changeText(noteField(), 'Written for the first account.');

    now += 5_000;
    await act(async () => store.setState({ uid: 'u2', sessionEpoch: 1 }));

    expect(screen.queryByLabelText(SELF_FINDING_COPY.noteLabel)).toBeNull();
    await fireEvent.press(button(SELF_FINDING_COPY.done));
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledWith(expect.objectContaining({ clientKey: `self-finding:${now}`, note: null }), 'u2');
  });

  // Only the first account is the store hydrating: after a sign-out, the sign-in is a switch too.
  it('starts the practice again at a sign-out and again at the sign-in after it', async () => {
    await openAndClose();
    await fireEvent.changeText(noteField(), 'Written for the first account.');

    await act(async () => store.setState({ uid: null, sessionEpoch: 1 }));
    expect(screen.queryByLabelText(SELF_FINDING_COPY.noteLabel)).toBeNull();
    await fireEvent.press(button(SELF_FINDING_COPY.done));
    await fireEvent.changeText(noteField(), 'Written while signed out.');

    now += 5_000;
    await act(async () => store.setState({ uid: 'u2', sessionEpoch: 2 }));

    expect(screen.queryByLabelText(SELF_FINDING_COPY.noteLabel)).toBeNull();
    await fireEvent.press(button(SELF_FINDING_COPY.done));
    await fireEvent.press(saveButton());
    expect(createVisit).toHaveBeenCalledWith(expect.objectContaining({ clientKey: `self-finding:${now}`, note: null }), 'u2');
  });

  it('keeps the draft when the first account arrives: the store hydrating is not a switch', async () => {
    mountStore({ uid: null });
    await openAndClose();
    await fireEvent.changeText(noteField(), 'Before the account loaded.');

    await act(async () => store.setState({ uid: 'u1', sessionEpoch: 1 }));

    expect(noteField().props.value).toBe('Before the account loaded.');
  });
});

// The Firebase fallback has no Visit RPCs.
it('says the practice is not available yet without Supabase, and calls nothing', async () => {
  mockUseSupabase = false;
  await render(<SelfFindingRoute />);

  expect(screen.getByText(SELF_FINDING_COPY.unavailable)).toBeTruthy();
  expect(screen.queryByText(firstPrompt().text)).toBeNull();
  expect(listVisits).not.toHaveBeenCalled();
  await fireEvent.press(button('Back'));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(createVisit).not.toHaveBeenCalled();
});
