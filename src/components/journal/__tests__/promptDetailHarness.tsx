import { act, render, screen } from '@testing-library/react-native';
import type { StoreApi, UseBoundStore } from 'zustand';
import PromptDetail from '../../../../app/prompt/[key]';
import { useJournalStore } from '../../../store/journalStore';
import { getOnboardingProfile } from '../../../services/onboardingProfile';
import { HomePromptOptionsProvider } from '../HomePromptOptionsProvider';
import { findPromptOption, selectHomePromptOptions } from '../homePromptOptions';
import { generatePrompts, type PromptOption, type PromptPart, type PromptSeed } from '../promptGenerator';
import { mockRecordingStore, resetPromptDetailMocks } from './promptDetailMocks';

// Fixtures and helpers the PromptDetail suites share. This file imports the modules
// promptDetailMocks.tsx stands in for, so a suite that imports it must register those mocks
// (jest hoists the registrations above the suite's imports).

export const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
export const mockGetProfile = getOnboardingProfile as jest.Mock;

export type ServerPromptFixture = {
  id: string;
  type: string;
  text: string;
  targetKind: string | null;
  targetId: string | null;
  payload?: { source: string; quotedSnippet?: string; sourceEntryId?: string };
};
export const serverPrompt = (id: string, text: string, targetKind: string | null = null, targetId: string | null = null): ServerPromptFixture => ({
  id,
  type: 'gap_fill',
  text,
  targetKind,
  targetId,
});
/** A quote-back server prompt (GOO-757): `serverPrompt` plus the quote and the entry it came from. */
export const quoteBackPrompt = (
  id: string,
  text: string,
  [targetKind, targetId]: [string, string],
  quotedSnippet: string,
  sourceEntryId: string,
): ServerPromptFixture => ({ ...serverPrompt(id, text, targetKind, targetId), payload: { source: 'quote_back', quotedSnippet, sourceEntryId } });
export const appearance = (quote: string, createdAt: string) => ({ entryId: `e-${createdAt}`, quote, sentiment: null, stance: null, createdAt });

export function mountStore(patch: Record<string, unknown> = {}) {
  store.setState(
    {
      uid: 'u1',
      parts: [],
      mentions: [],
      serverPrompts: [],
      pendingTranscriptions: [],
      entries: [],
      pipelineStatuses: {},
      accountDataGeneration: 0,
      loadPartAppearances: jest.fn().mockResolvedValue([]),
      loadMentionAppearances: jest.fn().mockResolvedValue([]),
      retireServerPrompt: (id: string) =>
        store.setState((s) => ({ serverPrompts: (s.serverPrompts as ServerPromptFixture[]).filter((p) => p.id !== id) })),
      ...patch,
    },
    true,
  );
}

/** What the home tab resolves `key` to for this store content on `day`. */
export function homeOption(
  day: number,
  key: string,
  { parts = [], serverPrompts = [], seed = null }: { parts?: PromptPart[]; serverPrompts?: ServerPromptFixture[]; seed?: PromptSeed | null } = {},
): PromptOption | null {
  return findPromptOption(
    selectHomePromptOptions({ serverPrompts, generated: generatePrompts(parts, [], seed), localDay: day, firstSession: null, answeredToday: [] }),
    key,
  );
}

/** Renders the screen under the app-wide options instance, as app/_layout.tsx mounts it. */
export const renderUnsettled = () => render(<PromptDetail />, { wrapper: HomePromptOptionsProvider });

/** Renders the screen and lets the onboarding-seed read settle. */
export async function renderScreen() {
  await renderUnsettled();
  await act(async () => {});
}

/** Every rendered text, top to bottom, for asserting what comes before what on the screen. */
export const textsInOrder = () => screen.queryAllByText(/\S/).map((node) => String(node.props.children));
export const recordButton = () => screen.getByRole('button', { name: 'Record' });
/** What Record hands beginRecord for a prompt: its text, its subject and its card key, and the
 *  hooks that hear how the tap went. */
export const recordOpts = (promptText: string, subject: unknown, promptKey: string) => ({
  promptText,
  subject,
  promptKey,
  onStart: expect.any(Function),
  onRefused: expect.any(Function),
});

/** Drops `key` from the provider's outcomes, as a start dispatched for it does. */
export const forgetOutcome = (outcomes: Record<string, 'saved' | 'failed'>, key: string | null) =>
  Object.fromEntries(Object.entries(outcomes).filter(([k]) => k !== key));
/** The provider's side of a take: a start dispatched for `key` (null: a take for no card). Like the
 *  provider, the attempt starts from no status and forgets the key's last save outcome. */
export const takeOpens = (key: string | null) =>
  act(async () =>
    mockRecordingStore.setState((s) => ({
      activePromptKey: key, takeInFlight: true, error: null, hint: null, takeOutcomes: forgetOutcome(s.takeOutcomes, key),
    })));
/** Native capture comes up. */
export const takeRecords = () => act(async () => mockRecordingStore.setState({ recording: true }));
/** A take that really started stops. The provider retires the server prompt it answered in the
 *  same render, and `status` is what the flow reports about the stop (a hint, or an error). Unless
 *  `settled` is false, the take's save outcome lands in the same render: failed when the stop
 *  reports an error, saved otherwise (in the app it lands a render or more later; see takeSettles). */
export const takeStops = (
  retiredId: string | null,
  status: { error?: string; hint?: string } = {},
  { settled = true }: { settled?: boolean } = {},
) =>
  act(async () => {
    mockRecordingStore.setState((s) => {
      const key = s.activePromptKey;
      const takeOutcomes = settled && key !== null
        ? { ...s.takeOutcomes, [key]: status.error ? 'failed' as const : 'saved' as const }
        : s.takeOutcomes;
      return { recording: false, takeInFlight: false, activePromptKey: null, ...status, takeOutcomes };
    });
    if (retiredId) (store.getState().retireServerPrompt as (id: string) => void)(retiredId);
  });
/** recording.ts reports a stopped take's save outcome, under the key it was started with. */
export const takeSettles = (key: string, saved: boolean, status: { error?: string } = {}) =>
  act(async () =>
    mockRecordingStore.setState((s) => ({ ...status, takeOutcomes: { ...s.takeOutcomes, [key]: saved ? 'saved' : 'failed' } })));
/** suggest-prompts replaces the whole open set after every enriched entry, answered or not. */
export const promptsReplaced = (serverPrompts: ServerPromptFixture[] = []) => act(async () => store.setState({ serverPrompts }));

export const ANSWERED = 'This prompt has been answered';
export const SAVE_FAILED = 'Could not save your recording. Try again.';
export const CLOSED = 'This question isn’t open anymore';
export const NONE_LINE = "Say whatever comes. There's no wrong answer.";
export const QUOTES_HEAD = "What you've said before";
export const CRITIC = { id: 'p1', name: 'The Critic', roleCategory: 'manager', description: 'Pushes so you are never caught out.' };
export const PLANNER = { id: 'p9', name: 'The Planner', roleCategory: 'manager', description: 'Keeps a list for everything.', frequency: 4 };
export const UNNAMED_PART_PROMPT = serverPrompt('s1', 'When that watchful voice speaks up, what does it want?', 'part', 'p1');

/** Each suite's beforeEach: the mocks reset, no onboarding seed, and an empty store for u1. */
export function beforeEachPromptDetail() {
  resetPromptDetailMocks();
  mockGetProfile.mockReset();
  mockGetProfile.mockResolvedValue(null);
  mountStore();
}
