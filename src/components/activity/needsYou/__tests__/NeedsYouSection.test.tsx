import React from 'react';
import { AccessibilityInfo, Alert, Platform, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { NeedsYouSection } from '../NeedsYouSection';
import { useJournalStore } from '../../../../store/journalStore';
import { parsePromptPayload } from '../../../../supabase/promptPayload';
import { offerMergeUndo } from '../../../part/mergeUndo';
import * as Sentry from '@sentry/react-native';
import { CollectionGrantRequiredError } from '../../../../services/collectionGrant';

const mockPush = jest.fn();
let mockOnline = true;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../../../../hooks/useNetworkStatus', () => ({ useNetworkStatus: () => mockOnline }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../part/mergeUndo', () => ({ offerMergeUndo: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../consent/CollectionConsentNote', () => ({
  CollectionConsentNoteAuto: () => {
    const { Text } = require('react-native');
    return <Text>collection note</Text>;
  },
}));
const mockFocusLater = jest.fn((_ref: { current: unknown }) => () => undefined);
jest.mock('../../../../utils/accessibilityFocus', () => ({
  focusAccessibilityLater: (ref: { current: unknown }) => mockFocusLater(ref),
}));
jest.mock('../../../../theme/ThemeContext', () =>
  require('../../../journal/__tests__/journalTabMocks').journalTabModuleMocks.themeContext(),
);

const mockStore = useJournalStore as unknown as jest.Mock & { getState: () => unknown };
mockStore.getState = () => ({ sessionIdentity: () => ({ uid: 'u1', epoch: 1 }) });

const OCT_1 = new Date(2026, 9, 1, 12);
const parts = [
  { id: 'a', name: 'Fixer' },
  { id: 'b', name: 'The Protector' },
  { id: 'c', name: 'The Hazy One' },
];
const mentions = [
  { id: 'm1', name: 'Teddy' },
  { id: 'm2', name: 'Theodore' },
];
const base = { text: '', priority: 4, targetId2: null, createdAt: OCT_1.toISOString() };
const partMerge = {
  ...base,
  id: 'pm',
  type: 'disambiguate',
  targetKind: 'part',
  targetId: 'a',
  targetId2: 'b',
  // The pre-GOO-939 production shape: a JSON string scalar, parsed on load.
  payload: parsePromptPayload(JSON.stringify({ suggestedName: 'The Protector', reason: 'Both guard against rejection.' })),
};
const personMerge = {
  ...base,
  id: 'pp',
  type: 'disambiguate',
  targetKind: 'person',
  targetId: 'm1',
  targetId2: 'm2',
  payload: { entryId: 'e1' },
};
const rename = {
  ...base,
  id: 'rn',
  type: 'rename',
  targetKind: 'part',
  targetId: 'c',
  payload: { suggestedName: 'The Unplugged Part' },
};

let state: Record<string, unknown>;
function setState(over: Record<string, unknown> = {}) {
  state = {
    serverPrompts: [rename, personMerge, partMerge],
    parts,
    mentions,
    entries: [{ id: 'e1', createdAt: new Date(2026, 8, 30, 12) }],
    mergeParts: jest.fn().mockResolvedValue(undefined),
    mergePersons: jest.fn().mockResolvedValue(undefined),
    renamePart: jest.fn().mockResolvedValue({ collision: false }),
    resolvePrompt: jest.fn().mockResolvedValue(undefined),
    getUndoableMerge: jest.fn(),
    undoMerge: jest.fn(),
    ...over,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
}

async function press(label: string) {
  await act(async () => {
    await fireEvent.press(screen.getByLabelText(label));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockOnline = true;
  setState();
});

describe('NeedsYouSection (GOO-941)', () => {
  it('renders nothing while there is nothing to decide', async () => {
    setState({ serverPrompts: [] });
    await render(<NeedsYouSection />);
    expect(screen.queryByText('Needs you')).toBeNull();
  });

  it('heads the section, then each group in order, as headers', async () => {
    await render(<NeedsYouSection />);
    expect(screen.getAllByRole('header')).toHaveLength(4);
    expect(screen.getByRole('header', { name: /Needs you.*3 decisions only you can make/ })).toBeTruthy();
    for (const title of ['Merge parts', 'Same person?', 'Rename']) {
      expect(screen.getByRole('header', { name: title })).toBeTruthy();
    }
    // Reading order is the visual order: merges, then people, then renames.
    const tree = JSON.stringify(screen.toJSON());
    const at = (t: string) => tree.indexOf(t);
    expect(at('Merge parts')).toBeLessThan(at('Same person?'));
    expect(at('Same person?')).toBeLessThan(at('A name that might fit better.'));
  });

  it('shows a reason parsed from a string payload, and no reason line when there is none', async () => {
    await render(<NeedsYouSection />);
    expect(screen.getByText('Both guard against rejection.')).toBeTruthy();
    expect(screen.getByText('Merging keeps “The Protector” and moves every entry onto it.')).toBeTruthy();
    expect(screen.getByText('Merging folds Theodore into Teddy. This can’t be undone.')).toBeTruthy();
    expect(screen.getByText('A name that might fit better.')).toBeTruthy();
  });

  it('states the question when a merge has no reason', async () => {
    await render(<NeedsYouSection />);
    // The person pair's payload carries no reason.
    expect(screen.getByText('These might be the same person.')).toBeTruthy();
    expect(screen.queryByText('These look like the same part.')).toBeNull();
  });

  it('reads pair titles as related names and a rename title as its question', async () => {
    await render(<NeedsYouSection />);
    expect(screen.getByLabelText('Fixer and The Protector')).toBeTruthy();
    expect(screen.getByLabelText('Teddy and Theodore')).toBeTruthy();
    expect(screen.getByLabelText('Rename The Hazy One to The Unplugged Part?')).toBeTruthy();
  });

  it('never truncates the inbox title or reason', async () => {
    await render(<NeedsYouSection />);
    expect(screen.getByText('Both guard against rejection.').props.numberOfLines).toBeUndefined();
    expect(screen.getByLabelText('Fixer and The Protector').props.numberOfLines).toBeUndefined();
  });

  it('shows that the dismissals are final', async () => {
    await render(<NeedsYouSection />);
    expect(screen.getByText('“Different people”, “Keep separate” and “Keep this name” are final. You won’t be asked again.')).toBeTruthy();
  });

  it('is not a live region: per-action announcements and the top bar speak instead', async () => {
    const { toJSON } = await render(<NeedsYouSection />);
    expect(JSON.stringify(toJSON())).not.toContain('"accessibilityLiveRegion":"polite"');
  });

  it('links to the source entry when known, and says only when it came up otherwise', async () => {
    await render(<NeedsYouSection />);
    expect(screen.getAllByText('Came up on Oct 1')).toHaveLength(2);
    const link = screen.getByRole('link', { name: 'Open your entry from September 30' });
    await fireEvent.press(link);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'e1' } });
  });

  it('merges a part pair after confirming, bound to the account that offered it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<NeedsYouSection />);
    await press('Merge Fixer and The Protector');
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    await act(async () => buttons[1].onPress?.());
    expect(state.mergeParts).toHaveBeenCalledWith('a', 'b', 'The Protector', 'u1');
    expect(state.resolvePrompt).toHaveBeenCalledWith('pm', 'answered', 'u1');
    alert.mockRestore();
  });

  it('merges a person pair after confirming', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<NeedsYouSection />);
    await press('Same person: Teddy and Theodore');
    await act(async () => (alert.mock.calls[0][2] as AlertButton[])[1].onPress?.());
    expect(state.mergePersons).toHaveBeenCalledWith('m1', 'm2', 'u1');
    alert.mockRestore();
  });

  it('labels a part pair Merge / Keep separate and a person pair Same person / Different people (GOO-1063)', async () => {
    await render(<NeedsYouSection />);
    expect(screen.getByRole('button', { name: 'Merge Fixer and The Protector' })).toHaveTextContent('Merge');
    expect(
      screen.getByRole('button', { name: 'Keep separate: Fixer and The Protector. You won’t be asked again.' }),
    ).toHaveTextContent('Keep separate');
    expect(screen.getByRole('button', { name: 'Same person: Teddy and Theodore' })).toHaveTextContent('Same person');
    expect(
      screen.getByRole('button', { name: 'Different people: Teddy and Theodore. You won’t be asked again.' }),
    ).toHaveTextContent('Different people');
    expect(screen.getAllByText('Keep separate')).toHaveLength(1);
    expect(screen.getAllByText('Merge')).toHaveLength(1);
  });

  it('keeps a person pair as different people for good', async () => {
    await render(<NeedsYouSection />);
    await press('Different people: Teddy and Theodore. You won’t be asked again.');
    expect(state.resolvePrompt).toHaveBeenCalledWith('pp', 'dismissed', 'u1');
  });

  it('renames, or keeps the name for good', async () => {
    await render(<NeedsYouSection />);
    await press('Rename The Hazy One to The Unplugged Part');
    expect(state.renamePart).toHaveBeenCalledWith('c', 'The Unplugged Part');
    expect(state.resolvePrompt).toHaveBeenCalledWith('rn', 'answered', 'u1');
    await press('Keep this name: The Hazy One. You won’t be asked again.');
    expect(state.resolvePrompt).toHaveBeenCalledWith('rn', 'dismissed', 'u1');
  });

  // GOO-918: a named merge or a rename needs the collection grant; the refusal is expected, so it is
  // explained beside the switch and not reported.
  it('explains a part merge refused for the grant beside the switch, without reporting it', async () => {
    const refusal = new CollectionGrantRequiredError('missing');
    setState({ mergeParts: jest.fn().mockRejectedValue(refusal) });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<NeedsYouSection />);
    expect(screen.queryByText('collection note')).toBeNull();
    await press('Merge Fixer and The Protector');
    await act(async () => (alert.mock.calls[0][2] as AlertButton[])[1].onPress?.());
    expect(screen.getByText(refusal.message)).toBeTruthy();
    expect(screen.getAllByText('collection note')).toHaveLength(1);
    expect(Sentry.captureException).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it('explains a rename refused for the grant beside the switch', async () => {
    const refusal = new CollectionGrantRequiredError('missing');
    setState({ renamePart: jest.fn().mockRejectedValue(refusal) });
    await render(<NeedsYouSection />);
    await press('Rename The Hazy One to The Unplugged Part');
    expect(screen.getByText(refusal.message)).toBeTruthy();
    expect(screen.getAllByText('collection note')).toHaveLength(1);
  });

  it('names being offline when an action fails without a connection, and keeps the card', async () => {
    mockOnline = false;
    setState({ resolvePrompt: jest.fn().mockRejectedValue(new Error('Network request failed')) });
    await render(<NeedsYouSection />);
    await press('Keep separate: Fixer and The Protector. You won’t be asked again.');
    await waitFor(() =>
      expect(screen.getByText('You seem to be offline. Try again when you’re connected.')).toBeTruthy(),
    );
    expect(screen.getByText('Fixer', { exact: false })).toBeTruthy();
  });

  it('shows the failure itself when online', async () => {
    setState({ resolvePrompt: jest.fn().mockRejectedValue(new Error('boom')) });
    await render(<NeedsYouSection />);
    await press('Keep this name: The Hazy One. You won’t be asked again.');
    expect(screen.getByText('We couldn’t save that. Please try again.')).toBeTruthy();
  });

  it('marks the busy action for assistive tech', async () => {
    let finish: () => void = () => {};
    setState({ resolvePrompt: jest.fn(() => new Promise<void>((r) => (finish = r))) });
    await render(<NeedsYouSection />);
    const keep = 'Different people: Teddy and Theodore. You won’t be asked again.';
    await act(async () => {
      fireEvent.press(screen.getByLabelText(keep));
    });
    expect(screen.getByLabelText(keep)).toBeBusy();
    expect(screen.getByLabelText(keep)).toBeDisabled();
    expect(screen.getByLabelText('Same person: Teddy and Theodore')).toBeDisabled();
    await act(async () => finish());
  });
  describe('after an action', () => {
    let focus: jest.SpyInstance;
    let announce: jest.SpyInstance;
    beforeEach(() => {
      jest.useFakeTimers();
      focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {});
      announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    });
    afterEach(() => {
      focus.mockRestore();
      announce.mockRestore();
      jest.useRealTimers();
    });

    it('moves focus to the heading when a card it acted on goes away', async () => {
      const view = await render(<NeedsYouSection />);
      await press('Different people: Teddy and Theodore. You won’t be asked again.');
      setState({ serverPrompts: [rename, partMerge] });
      await view.rerender(<NeedsYouSection />);
      expect(mockFocusLater).toHaveBeenCalledTimes(1);
      // The section heading: what VoiceOver lands on instead of the top of the screen.
      expect(mockFocusLater.mock.calls[0][0].current).toBeTruthy();
    });

    it('hands focus back to the screen when the last card goes', async () => {
      const onEmptied = jest.fn();
      setState({ serverPrompts: [personMerge] });
      const view = await render(<NeedsYouSection onEmptiedAfterAction={onEmptied} />);
      await press('Different people: Teddy and Theodore. You won’t be asked again.');
      setState({ serverPrompts: [] });
      await view.rerender(<NeedsYouSection onEmptiedAfterAction={onEmptied} />);
      await act(() => jest.runAllTimers());
      expect(onEmptied).toHaveBeenCalledTimes(1);
      expect(mockFocusLater).not.toHaveBeenCalled();
    });

    it('leaves focus alone when a card goes without an action here (another device)', async () => {
      const onEmptied = jest.fn();
      const view = await render(<NeedsYouSection onEmptiedAfterAction={onEmptied} />);
      setState({ serverPrompts: [] });
      await view.rerender(<NeedsYouSection onEmptiedAfterAction={onEmptied} />);
      expect(mockFocusLater).not.toHaveBeenCalled();
      expect(onEmptied).not.toHaveBeenCalled();
    });

    it('leaves a part merge to the Undo alert, which says it, and announces a person merge', async () => {
      (offerMergeUndo as jest.Mock).mockResolvedValueOnce(true);
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await render(<NeedsYouSection />);
      await press('Merge Fixer and The Protector');
      await act(async () => (alert.mock.calls[0][2] as AlertButton[])[1].onPress?.());
      expect(announce).not.toHaveBeenCalledWith('Merged');
      await press('Same person: Teddy and Theodore');
      await act(async () => (alert.mock.calls[1][2] as AlertButton[])[1].onPress?.());
      expect(announce).toHaveBeenCalledWith('Merged');
      alert.mockRestore();
    });

    it('speaks a failure on iOS, where the inline error is not a live region', async () => {
      const os = Platform.OS;
      Platform.OS = 'ios';
      setState({ resolvePrompt: jest.fn().mockRejectedValue(new Error('boom')) });
      await render(<NeedsYouSection />);
      await press('Keep this name: The Hazy One. You won’t be asked again.');
      expect(announce).toHaveBeenCalledWith('We couldn’t save that. Please try again.');
      Platform.OS = os;
    });
  });
});
