import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { StoreApi, UseBoundStore } from 'zustand';

import ImportRoute from '../../../../app/import';
import { useJournalStore } from '../../../store/journalStore';
import { importJournalEntries, loadJournalImportState } from '../../../supabase/journalImports';
import { confirmPartSuggestion, dismissPartSuggestion, dismissPartSuggestionRun } from '../../../supabase/partSuggestions';
import { loadTranscriptionPreference, onTranscriptionPreferenceLanded, saveCloudConsent } from '../../../services/transcriptionPreference';
import { CLOUD_CONSENT_VERSION, type TranscriptionPreference } from '../../../services/transcriptionPreferenceState';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';
import { COLLECTION_NOTE_COPY } from '../../consent/collectionNoteCopy';
import { CONSENT_ROW_LABEL } from '../../consent/consentToggleCopy';
import { pickJournalExport } from '../../../services/journalImport/pickJournalExport';
import { fromPostgrestError } from '../../../utils/errors';
import * as Sentry from '@sentry/react-native';
import { IMPORT_COPY, suggestionActionLabel } from '../journalImportCopy';

// GOO-784 / GOO-621: bring in past writing. Nothing is sent before confirm, and not even then
// without the collection grant (GOO-918); parts suggested from it wait for Keep.

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockUseSupabase = true;

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ back: mockBack, replace: jest.fn(), push: mockPush, canGoBack: () => true }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette, 1) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({})) };
});
jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../../supabase/journalImports', () => ({ importJournalEntries: jest.fn(), loadJournalImportState: jest.fn() }));
jest.mock('../../../supabase/partSuggestions', () => ({
  confirmPartSuggestion: jest.fn(),
  dismissPartSuggestion: jest.fn(),
  dismissPartSuggestionRun: jest.fn(),
}));
// GOO-918's real gate, hook and note run; only the services under them are faked, as its own tests
// do: the stored device grant, its write, and the withdrawal authority.
jest.mock('../../../services/transcriptionPreference', () => ({
  loadTranscriptionPreference: jest.fn(),
  saveCloudConsent: jest.fn(),
  onTranscriptionPreferenceLanded: jest.fn(),
}));
const mockWithdrawals = jest.fn();
const mockReinstate = jest.fn();
jest.mock('../../../supabase/journal', () => ({
  activeProcessingWithdrawals: (...args: unknown[]) => mockWithdrawals(...args),
  reinstateAccountProcessing: (...args: unknown[]) => mockReinstate(...args),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../services/journalImport/pickJournalExport', () => ({ pickJournalExport: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../services/crisisResourceLink', () => ({ openCrisisResource: jest.fn() }));
jest.mock('../../../services/openExternalLink', () => ({
  createLinkTaps: () => ({ open: jest.fn(async () => 'system'), cancel: jest.fn() }),
}));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const importEntries = importJournalEntries as jest.Mock;
const loadState = loadJournalImportState as jest.Mock;
const loadPref = loadTranscriptionPreference as jest.Mock;
const saveConsent = saveCloudConsent as jest.Mock;
const onLanded = onTranscriptionPreferenceLanded as jest.Mock;
let landedListeners: (() => void)[] = [];
/** Whether the device holds u1's grant for the current collection disclosure. */
let deviceGrant = true;
const preference = (): TranscriptionPreference => ({
  choice: null,
  cloudConsents: deviceGrant ? { u1: { at: 1, version: CLOUD_CONSENT_VERSION } } : {},
  unboundCloudConsent: null,
});
const announceLanded = () => {
  for (const listener of landedListeners) listener();
};
const COLLECTION_WITHDRAWAL = { scope: 'collection', requestedAt: 't', requestedBy: 'u1', effectiveAt: 't', reinstatedAt: null };
const collectionSwitch = () => screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection });
/** Confirm is live only once the screen has read 'granted'. */
const grantRead = () => waitFor(() => expect(button(IMPORT_COPY.confirm(2))).toBeEnabled());
const pick = pickJournalExport as jest.Mock;
const confirmSuggestion = confirmPartSuggestion as jest.Mock;
const dismissSuggestion = dismissPartSuggestion as jest.Mock;
const dismissRun = dismissPartSuggestionRun as jest.Mock;
const loadAll = jest.fn();

const EMPTY = { entries: [], run: null, suggestions: [], keptCount: 0 };
const PASTED = '# 2024-03-02\nA synthetic page about planting tomatoes with a neighbour.\n\n# 2024-03-05\nAnother synthetic page about the rain and a long walk.';

const button = (name: string | RegExp) => screen.getByRole('button', { name });

function mountStore(patch: Record<string, unknown> = {}) {
  store.setState({ uid: 'u1', parts: [], loadAll, ...patch }, true);
}

async function pasteAndPreview(text = PASTED) {
  await waitFor(() => expect(button(IMPORT_COPY.pasteInstead)).toBeTruthy());
  await fireEvent.press(button(IMPORT_COPY.pasteInstead));
  await fireEvent.changeText(screen.getByLabelText(IMPORT_COPY.pasteLabel), text);
  await fireEvent.press(button(IMPORT_COPY.previewPaste));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSupabase = true;
  mountStore();
  loadState.mockResolvedValue(EMPTY);
  process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
  deviceGrant = true;
  loadPref.mockImplementation(async () => preference());
  saveConsent.mockImplementation(async () => {
    deviceGrant = true;
    announceLanded();
    return true;
  });
  mockWithdrawals.mockResolvedValue([]);
  mockReinstate.mockResolvedValue(undefined);
  landedListeners = [];
  onLanded.mockImplementation((listener: () => void) => {
    landedListeners = [...landedListeners, listener];
    return () => {
      landedListeners = landedListeners.filter((l) => l !== listener);
    };
  });
  importEntries.mockResolvedValue('batch-1');
});

afterAll(() => {
  delete process.env.EXPO_PUBLIC_USE_SUPABASE;
});

describe('the import screen before anything is sent', () => {
  it('offers a file or pasted text, with no microphone involved', async () => {
    await render(<ImportRoute />);
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.title)).toBeTruthy());
    expect(button(IMPORT_COPY.chooseFile)).toBeTruthy();
    expect(screen.getByText(IMPORT_COPY.formats)).toBeTruthy();
  });

  it('previews pasted writing: the count, the dates, and every entry, before any upload', async () => {
    await render(<ImportRoute />);
    await pasteAndPreview();
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.reviewTitle(2))).toBeTruthy());
    expect(screen.getByText('Written Mar 2, 2024 to Mar 5, 2024')).toBeTruthy();
    expect(screen.getByText(/^1\. Mar 2, 2024/)).toBeTruthy();
    expect(importEntries).not.toHaveBeenCalled();
  });

  it('lets the person leave an entry out and put it back', async () => {
    await render(<ImportRoute />);
    await pasteAndPreview();
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.reviewTitle(2))).toBeTruthy());
    // Each control names its entry's number, date and opening words, so no two read alike.
    expect(button(`${IMPORT_COPY.leaveOut}: entry 1, Mar 2, 2024, A synthetic page about planting tomatoes with a neighbour.`)).toBeTruthy();
    await fireEvent.press(button(/^Leave out: entry 2, Mar 5, 2024, Another synthetic page/));
    expect(screen.getByText(IMPORT_COPY.reviewTitle(1))).toBeTruthy();
    expect(screen.getByText(IMPORT_COPY.leftOutByYou(1))).toBeTruthy();
    await fireEvent.press(button(/^Put back: Mar 5, 2024, Another synthetic page/));
    expect(screen.getByText(IMPORT_COPY.reviewTitle(2))).toBeTruthy();
  });

  it('says a zip, an unreadable file or a failed parse plainly, with nothing to confirm', async () => {
    pick.mockResolvedValueOnce({ kind: 'picked', name: 'Journal.zip', mimeType: 'application/zip', content: new Uint8Array([1]) });
    await render(<ImportRoute />);
    await waitFor(() => expect(button(IMPORT_COPY.chooseFile)).toBeTruthy());
    await fireEvent.press(button(IMPORT_COPY.chooseFile));
    await waitFor(() => expect(screen.getByText(/That’s a zip file/)).toBeTruthy());

    pick.mockResolvedValueOnce({ kind: 'too_big' });
    await fireEvent.press(button(IMPORT_COPY.chooseFile));
    await waitFor(() => expect(screen.getByText(/too large to read/)).toBeTruthy());

    pick.mockResolvedValueOnce({ kind: 'unreadable' });
    await fireEvent.press(button(IMPORT_COPY.chooseFile));
    await waitFor(() => expect(screen.getByText(/Couldn’t open that file/)).toBeTruthy());

    pick.mockResolvedValueOnce({ kind: 'canceled' });
    await fireEvent.press(button(IMPORT_COPY.chooseFile));
    await waitFor(() => expect(screen.queryByText(/Couldn’t open that file/)).toBeNull());

    pick.mockResolvedValueOnce({ kind: 'picked', name: 'Journal.json', mimeType: 'application/json', content: new TextEncoder().encode('{"entries": [') });
    await fireEvent.press(button(IMPORT_COPY.chooseFile));
    await waitFor(() => expect(screen.getByText(/ends partway through/)).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Bring in/ })).toBeNull();
    expect(importEntries).not.toHaveBeenCalled();

    await fireEvent.press(button(IMPORT_COPY.startOver));
    expect(button(IMPORT_COPY.chooseFile)).toBeTruthy();
  });

  it('marks a partial read as partial, and names what was left out', async () => {
    await render(<ImportRoute />);
    await pasteAndPreview(`${PASTED}\n\n# 2024-03-07\nToo short here.`);
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.partial)).toBeTruthy());
    expect(screen.getByText(/1 entry has fewer than 5 words and was left out/)).toBeTruthy();
  });
});

describe('consent before upload (GOO-918)', () => {
  it('shows no grant note beside a failed read, where there is nothing to send', async () => {
    deviceGrant = false;
    pick.mockResolvedValueOnce({ kind: 'picked', name: 'Journal.json', mimeType: 'application/json', content: new TextEncoder().encode('{"entries": [') });
    await render(<ImportRoute />);
    await waitFor(() => expect(button(IMPORT_COPY.chooseFile)).toBeTruthy());
    await fireEvent.press(button(IMPORT_COPY.chooseFile));
    await waitFor(() => expect(screen.getByText(/ends partway through/)).toBeTruthy());
    await waitFor(() => expect(loadPref).toHaveBeenCalled());
    expect(screen.queryByText(COLLECTION_NOTE_COPY.missing)).toBeNull();
    expect(screen.queryByRole('switch', { name: CONSENT_ROW_LABEL.collection })).toBeNull();
  });

  it('shows the inline note, keeps the import local and confirm inert, and never calls import_entries without the grant', async () => {
    deviceGrant = false;
    await render(<ImportRoute />);
    await pasteAndPreview();
    await waitFor(() => expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy());
    expect(screen.getByText(IMPORT_COPY.reviewTitle(2))).toBeTruthy();
    expect(button(IMPORT_COPY.confirm(2))).toBeDisabled();
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    expect(importEntries).not.toHaveBeenCalled();
    expect(collectionSwitch().props.value).toBe(false);
  });

  it('turning collection on from the note records the grant, lifts the note, and the same review can then be sent', async () => {
    deviceGrant = false;
    await render(<ImportRoute />);
    await pasteAndPreview();
    await waitFor(() => expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy());
    await fireEvent(collectionSwitch(), 'valueChange', true);
    await waitFor(() => expect(screen.queryByText(COLLECTION_NOTE_COPY.missing)).toBeNull());
    expect(saveConsent).toHaveBeenCalledWith('u1', expect.any(Number), 'app_queued_prompt');
    expect(mockReinstate).not.toHaveBeenCalled();
    await grantRead();
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(importEntries).toHaveBeenCalledTimes(1));
  });

  it('with collection withdrawn, sends nothing until the note turns it back on', async () => {
    mockWithdrawals.mockResolvedValue([COLLECTION_WITHDRAWAL]);
    mockReinstate.mockImplementation(async () => {
      mockWithdrawals.mockResolvedValue([]);
    });
    await render(<ImportRoute />);
    await pasteAndPreview();
    await waitFor(() => expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy());
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    expect(importEntries).not.toHaveBeenCalled();
    await fireEvent(collectionSwitch(), 'valueChange', true);
    await waitFor(() => expect(mockReinstate).toHaveBeenCalledWith('collection', 'u1'));
    await grantRead();
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(importEntries).toHaveBeenCalledTimes(1));
  });

  it('lifts the note when a grant lands from elsewhere', async () => {
    deviceGrant = false;
    await render(<ImportRoute />);
    await pasteAndPreview();
    await waitFor(() => expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy());
    deviceGrant = true;
    await act(async () => announceLanded());
    await waitFor(() => expect(screen.queryByText(COLLECTION_NOTE_COPY.missing)).toBeNull());
    await grantRead();
  });

  it('says when the grant could not be checked, sends nothing, and checks again from the note alone', async () => {
    mockWithdrawals.mockRejectedValue(new Error('Network request failed'));
    await render(<ImportRoute />);
    await pasteAndPreview();
    await waitFor(() => expect(screen.getByText(COLLECTION_NOTE_COPY.unknown)).toBeTruthy());
    expect(screen.queryByRole('switch', { name: CONSENT_ROW_LABEL.collection })).toBeNull();
    // One retry, the note's own: the screen adds none.
    expect(screen.getAllByRole('button', { name: COLLECTION_NOTE_COPY.retry })).toHaveLength(1);
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    expect(importEntries).not.toHaveBeenCalled();

    mockWithdrawals.mockResolvedValue([]);
    await fireEvent.press(button(COLLECTION_NOTE_COPY.retry));
    await waitFor(() => expect(screen.queryByText(COLLECTION_NOTE_COPY.unknown)).toBeNull());
    await grantRead();
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(importEntries).toHaveBeenCalledTimes(1));
  });

  it('checks again at confirm: a grant gone in between stops the upload', async () => {
    await render(<ImportRoute />);
    await pasteAndPreview();
    await grantRead();
    expect(screen.queryByText(COLLECTION_NOTE_COPY.missing)).toBeNull();
    // Withdrawn on another screen, with nothing announced here: only the backstop sees it.
    mockWithdrawals.mockResolvedValue([COLLECTION_WITHDRAWAL]);
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy());
    expect(screen.getByText(IMPORT_COPY.grantRefused)).toBeTruthy();
    expect(importEntries).not.toHaveBeenCalled();
  });

  it('says a refused Confirm even when the next read is granted, and clears it on the next Confirm', async () => {
    await render(<ImportRoute />);
    await pasteAndPreview();
    await grantRead();
    // A transient failure at the backstop only; every read after it answers.
    mockWithdrawals.mockRejectedValueOnce(new Error('Network request failed'));
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.grantRefused)).toBeTruthy());
    expect(screen.queryByText(COLLECTION_NOTE_COPY.unknown)).toBeNull();
    expect(importEntries).not.toHaveBeenCalled();
    await grantRead();
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(importEntries).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(IMPORT_COPY.grantRefused)).toBeNull();
  });

  it('with the grant, sends journal_export as the signed-in account and moves to progress', async () => {
    const imported = {
      entries: [
        { id: 'e1', status: 'enriched', createdAtMs: Date.now() },
        { id: 'e2', status: 'received', createdAtMs: Date.now() },
      ],
      run: null,
      suggestions: [],
    };
    loadState.mockResolvedValueOnce(EMPTY).mockResolvedValue(imported);
    await render(<ImportRoute />);
    await pasteAndPreview();
    await grantRead();
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(screen.getByText('1 of 2 entries read')).toBeTruthy());
    const [request] = importEntries.mock.calls[0];
    expect(request).toMatchObject({ sourceKind: 'journal_export', expectedUid: 'u1' });
    expect(request.entries).toHaveLength(2);
    expect(request.clientKey).toMatch(/^import:/);
    expect(loadAll).toHaveBeenCalled();
    expect(screen.getByText(IMPORT_COPY.drainNote)).toBeTruthy();
    expect(screen.getByText(IMPORT_COPY.readingForParts)).toBeTruthy();
  });

  it('retries a fault with the same key, and shows a refusal in words', async () => {
    importEntries.mockRejectedValueOnce(new Error('Network request failed')).mockRejectedValueOnce(
      fromPostgrestError({ message: 'import_entry_too_short', code: '22023', details: 'entry 1' }),
    );
    await render(<ImportRoute />);
    await pasteAndPreview();
    await grantRead();
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(screen.getByText(/Couldn’t reach GoodParts/)).toBeTruthy());
    await fireEvent.press(button('Retry'));
    await waitFor(() => expect(screen.getByText(/Entry 2 couldn’t be accepted/)).toBeTruthy());
    expect(importEntries.mock.calls[0][0].clientKey).toBe(importEntries.mock.calls[1][0].clientKey);
  });

  it('shows the existing import when the account already has one', async () => {
    importEntries.mockRejectedValue(fromPostgrestError({ message: 'import_limit_reached', code: 'P0001' }));
    loadState.mockResolvedValueOnce(EMPTY).mockResolvedValue({
      entries: [{ id: 'e1', status: 'enriched', createdAtMs: Date.now() }],
      run: { runId: 'r1', state: 'empty', entryCount: 1, openCount: 0, createdAtMs: Date.now(), dismissed: false },
      suggestions: [],
    });
    await render(<ImportRoute />);
    await pasteAndPreview();
    await grantRead();
    await fireEvent.press(button(IMPORT_COPY.confirm(2)));
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.suggestionsNone)).toBeTruthy());
  });
});

describe('parts suggested from past writing (decision 020)', () => {
  const suggestion = {
    id: 's1',
    runId: 'r1',
    name: 'The Gardener',
    roleCategory: 'manager',
    description: 'Tends to plans.',
    evidenceCount: 2,
    firstQuote: 'synthetic quote about seedlings',
    existingPartId: 'p1',
  };
  const withSuggestion = {
    entries: [{ id: 'e1', status: 'enriched', createdAtMs: Date.now() }],
    run: { runId: 'r1', state: 'ready', entryCount: 1, openCount: 1, createdAtMs: Date.now(), dismissed: false },
    suggestions: [suggestion],
  };

  beforeEach(() => {
    mountStore({ parts: [{ id: 'p1', name: 'The Planner' }] });
    loadState.mockResolvedValue(withSuggestion);
    confirmSuggestion.mockResolvedValue('p1');
    dismissSuggestion.mockResolvedValue(undefined);
    dismissRun.mockResolvedValue(undefined);
  });

  it('labels them honestly and writes nothing until Keep', async () => {
    await render(<ImportRoute />);
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.suggestionsEyebrow)).toBeTruthy());
    expect(screen.getByText(IMPORT_COPY.suggestionsHonesty)).toBeTruthy();
    expect(screen.getByText('From 2 entries · Adds to The Planner')).toBeTruthy();
    expect(screen.getByText('“synthetic quote about seedlings”')).toBeTruthy();
    expect(confirmSuggestion).not.toHaveBeenCalled();

    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener')));
    await waitFor(() => expect(confirmSuggestion).toHaveBeenCalledWith('s1', undefined));
    expect(loadAll).toHaveBeenCalled();
  });

  it('renames through the confirm, and lets one or all go without writing a part', async () => {
    await render(<ImportRoute />);
    await waitFor(() => expect(button(suggestionActionLabel(IMPORT_COPY.rename, 'The Gardener'))).toBeTruthy());
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.rename, 'The Gardener')));
    await fireEvent.changeText(screen.getByLabelText(suggestionActionLabel(IMPORT_COPY.nameLabel, 'The Gardener')), '  The Tender  ');
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.keepAs, 'The Gardener')));
    await waitFor(() => expect(confirmSuggestion).toHaveBeenCalledWith('s1', 'The Tender'));
    loadAll.mockClear();
    // The test's server still lists it; in the app a kept suggestion leaves the list.
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.cancel, 'The Gardener')));

    await waitFor(() => expect(button(suggestionActionLabel(IMPORT_COPY.notThis, 'The Gardener'))).toBeTruthy());
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.notThis, 'The Gardener')));
    await waitFor(() => expect(dismissSuggestion).toHaveBeenCalledWith('s1'));

    await waitFor(() => expect(button(IMPORT_COPY.letAllGo)).toBeTruthy());
    await fireEvent.press(button(IMPORT_COPY.letAllGo));
    await waitFor(() => expect(dismissRun).toHaveBeenCalledWith('r1'));
    expect(loadAll).not.toHaveBeenCalled();
  });

  it('names the part on every action, so a screen reader can tell two cards apart', async () => {
    loadState.mockResolvedValue({
      ...withSuggestion,
      suggestions: [suggestion, { ...suggestion, id: 's2', name: 'The Lookout', existingPartId: null }],
    });
    await render(<ImportRoute />);
    await waitFor(() => expect(button('Keep: The Lookout')).toBeTruthy());
    expect(button('Keep: The Gardener')).toBeTruthy();
    expect(button('Not this: The Lookout')).toBeTruthy();
    expect(button('Rename: The Gardener')).toBeTruthy();
  });

  it('names the part on the rename controls too, so two cards renaming at once stay apart', async () => {
    loadState.mockResolvedValue({
      ...withSuggestion,
      suggestions: [suggestion, { ...suggestion, id: 's2', name: 'The Lookout', existingPartId: null }],
    });
    await render(<ImportRoute />);
    await waitFor(() => expect(button('Rename: The Lookout')).toBeTruthy());
    await fireEvent.press(button('Rename: The Gardener'));
    await fireEvent.press(button('Rename: The Lookout'));

    for (const name of ['The Gardener', 'The Lookout']) {
      expect(screen.getByLabelText(`Part name: ${name}`)).toBeTruthy();
      expect(button(`Keep with this name: ${name}`)).toBeTruthy();
      expect(button(`Cancel: ${name}`)).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: IMPORT_COPY.cancel })).toBeNull();

    await fireEvent.press(button('Cancel: The Lookout'));
    expect(button('Rename: The Lookout')).toBeTruthy();
    expect(button('Cancel: The Gardener')).toBeTruthy();
  });

  it('sends no typed name to confirm_part_suggestion without the grant, and says so without reporting it', async () => {
    deviceGrant = false;
    await render(<ImportRoute />);
    await waitFor(() => expect(button(suggestionActionLabel(IMPORT_COPY.rename, 'The Gardener'))).toBeTruthy());
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.rename, 'The Gardener')));
    await fireEvent.changeText(screen.getByLabelText(suggestionActionLabel(IMPORT_COPY.nameLabel, 'The Gardener')), 'The Tender');
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.keepAs, 'The Gardener')));
    // Names the switch rather than 'Try again', which cannot work until collection is on.
    await waitFor(() => expect(screen.getByText(new CollectionGrantRequiredError('missing').message)).toBeTruthy());
    expect(screen.queryByText(IMPORT_COPY.grantRefused)).toBeNull();
    expect(confirmSuggestion).not.toHaveBeenCalled();
    expect(loadAll).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('sends no keep while the grant cannot be checked', async () => {
    mockWithdrawals.mockRejectedValue(new Error('offline'));
    await render(<ImportRoute />);
    await waitFor(() => expect(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener'))).toBeTruthy());
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener')));
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.grantRefused)).toBeTruthy());
    expect(confirmSuggestion).not.toHaveBeenCalled();
  });

  it('says a suggestion whose writing was deleted can only be let go, without reporting it', async () => {
    confirmSuggestion.mockRejectedValueOnce(fromPostgrestError({ message: 'suggestion_evidence_missing', code: 'P0002' }));
    await render(<ImportRoute />);
    await waitFor(() => expect(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener'))).toBeTruthy());
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener')));
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.evidenceGone)).toBeTruthy());
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('says why a name was refused, and stays quiet about a suggestion already settled', async () => {
    confirmSuggestion
      .mockRejectedValueOnce(fromPostgrestError({ message: 'invalid_part_name', code: '22023' }))
      .mockRejectedValueOnce(fromPostgrestError({ message: 'suggestion_not_open', code: 'P0001' }))
      .mockRejectedValueOnce(new Error('Network request failed'));
    await render(<ImportRoute />);
    await waitFor(() => expect(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener'))).toBeTruthy());
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener')));
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.nameRefused)).toBeTruthy());
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener')));
    await waitFor(() => expect(screen.queryByText(IMPORT_COPY.nameRefused)).toBeNull());
    await fireEvent.press(button(suggestionActionLabel(IMPORT_COPY.keep, 'The Gardener')));
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.verdictFailed)).toBeTruthy());
  });
});

describe('after the suggestions are handled', () => {
  const handled = (keptCount: number, dismissed = false) => ({
    entries: [{ id: 'e1', status: 'enriched', createdAtMs: Date.now() }],
    run: { runId: 'r1', state: 'ready', entryCount: 1, openCount: 0, createdAtMs: Date.now(), dismissed },
    suggestions: [],
    keptCount,
  });

  it('says the kept parts are on the map only when a part was kept', async () => {
    loadState.mockResolvedValue(handled(1));
    await render(<ImportRoute />);
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.suggestionsDone)).toBeTruthy());
  });

  it('says every suggestion was let go when none was kept, never that parts were kept', async () => {
    loadState.mockResolvedValue(handled(0, true));
    await render(<ImportRoute />);
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.suggestionsLetGo)).toBeTruthy());
    expect(screen.queryByText(IMPORT_COPY.suggestionsDone)).toBeNull();
  });

  it('says so when letting them all go failed, and keeps them on screen', async () => {
    loadState.mockResolvedValue({
      entries: [{ id: 'e1', status: 'enriched', createdAtMs: Date.now() }],
      run: { runId: 'r1', state: 'ready', entryCount: 1, openCount: 1, createdAtMs: Date.now(), dismissed: false },
      suggestions: [{ id: 's1', runId: 'r1', name: 'The Gardener', roleCategory: 'manager', description: 'Tends to plans.', evidenceCount: 1, firstQuote: null, existingPartId: null }],
      keptCount: 0,
    });
    dismissRun.mockRejectedValueOnce(new Error('Network request failed'));
    await render(<ImportRoute />);
    await waitFor(() => expect(button(IMPORT_COPY.letAllGo)).toBeTruthy());
    await fireEvent.press(button(IMPORT_COPY.letAllGo));
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.suggestionsFailed)).toBeTruthy());
    expect(screen.getByText('The Gardener')).toBeTruthy();
  });

  it('stops waiting on entries that never finished, and says how many', async () => {
    const long = Date.now() - 24 * 60 * 60_000;
    loadState.mockResolvedValue({
      entries: [
        { id: 'e1', status: 'enriched', createdAtMs: long },
        { id: 'e2', status: 'analyzing', createdAtMs: long },
      ],
      run: null,
      suggestions: [],
      keptCount: 0,
    });
    await render(<ImportRoute />);
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.stalledLine(1))).toBeTruthy());
    expect(screen.queryByText(IMPORT_COPY.drainNote)).toBeNull();
    expect(screen.getByText(IMPORT_COPY.suggestionsNone)).toBeTruthy();
  });
});

describe('the import screen around the edges', () => {
  it('is unavailable on the Firebase fallback', async () => {
    mockUseSupabase = false;
    await render(<ImportRoute />);
    expect(screen.getByText(IMPORT_COPY.unavailable)).toBeTruthy();
    expect(loadState).not.toHaveBeenCalled();
  });

  it('offers a retry when the import state cannot be read', async () => {
    loadState.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(EMPTY);
    await render(<ImportRoute />);
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.loadFailed)).toBeTruthy());
    await fireEvent.press(button('Retry'));
    await waitFor(() => expect(button(IMPORT_COPY.chooseFile)).toBeTruthy());
  });

  it('starts again for a different account, dropping the review', async () => {
    await render(<ImportRoute />);
    await pasteAndPreview();
    await waitFor(() => expect(screen.getByText(IMPORT_COPY.reviewTitle(2))).toBeTruthy());
    await act(async () => {
      store.setState({ uid: 'u2' });
    });
    await waitFor(() => expect(button(IMPORT_COPY.chooseFile)).toBeTruthy());
    expect(screen.queryByText(IMPORT_COPY.reviewTitle(2))).toBeNull();
  });
});
