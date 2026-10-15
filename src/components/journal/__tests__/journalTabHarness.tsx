import { screen, within } from '@testing-library/react-native';
import { useJournalStore } from '../../../store/journalStore';
import { hasSeenFirstCompletion, markFirstCompletionSeen } from '../../../services/firstCompletionSeen';
import { resetHomeMocks } from './journalTabMocks';

// Fixtures and helpers the JournalTab suites share. This file imports the modules
// journalTabMocks.tsx stands in for, so a suite that imports it must register those mocks (jest
// hoists the registrations above the suite's imports).

export const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };

// The journal store's state. A live binding: a suite reads the value setState last put here.
export let state: Record<string, unknown>;
export function setState(patch: Record<string, unknown>) {
  state = { ...state, ...patch };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState = jest.fn(() => state);
}

export const prompt = (id: string) => ({ id, text: `Prompt ${id}` });
export const DEFAULT_DAILY = "What's been taking up the most room in your head lately?";
export const SPEAK_FREELY = 'Speak freely';

/** Every prompt card's Record button, in list order. */
export const recordButtons = () => screen.getAllByRole('button', { name: /^Record: / });
/** What a record control hands beginRecord: the option's text and subject, and the hooks that
 *  hear how the tap went (a dispatch, on the tap or later from the consent sheet's Accept, or the
 *  gate that refused it). */
export const recordOpts = (promptText: string | undefined, subject: unknown) => ({
  promptText,
  subject,
  onStart: expect.any(Function),
  onRefused: expect.any(Function),
});
export const speakFreely = () => screen.getByRole('button', { name: SPEAK_FREELY });
/** Every rendered text, top to bottom, for asserting what comes before what on the screen. */
export const textsInOrder = () => screen.queryAllByText(/\S/).map((node) => String(node.props.children));
/** The prompt card holding `text`: the nearest ancestor of its Record button that also shows it. */
export function cardFor(text: string) {
  let node = screen.getByRole('button', { name: `Record: ${text}` });
  while (within(node).queryByText(text) === null) {
    if (!node.parent) throw new Error(`No card holds "${text}"`);
    node = node.parent;
  }
  return node;
}

/** Each suite's beforeEach: the mocks reset, the first completion already seen, and a store with
 *  one entry and one server prompt for u1. */
export function beforeEachJournalTab() {
  resetHomeMocks();
  (hasSeenFirstCompletion as jest.Mock).mockResolvedValue(true);
  (markFirstCompletionSeen as jest.Mock).mockResolvedValue(undefined);
  state = {};
  setState({
    entries: [{ id: 'e1' }],
    isLoading: false,
    error: null,
    pendingTranscriptions: [],
    pipelineStatuses: {},
    serverPrompts: [prompt('a')],
    parts: [],
    mentions: [],
    uid: 'u1',
    retireServerPrompt: jest.fn(),
    resolvePrompt: jest.fn().mockResolvedValue(undefined),
    initialize: jest.fn(),
  });
}
