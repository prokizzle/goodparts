import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';
import { askJournal } from '../../../services/recallClient';
import { resetRecallClock } from '../../../services/recallAskClock';
import { AskJournalScreen } from '../AskJournalScreen';
import { RECALL_COPY } from '../recallCopy';
import { CONSENT_ROW_LABEL } from '../../consent/consentToggleCopy';
import { COLLECTION_NOTE_COPY } from '../../consent/collectionNoteCopy';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';

// GOO-788: wiring only. What each outcome shows is decided and tested in recallView.ts and the
// gates; these check that the screen sends, drops, routes and renders what those return.

const mockPush = jest.fn();
const mockFlag = { on: true };
const mockStore = {
  identity: { uid: 'u1' as string | null, epoch: 1 },
  state: {} as Record<string, unknown>,
};

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/crisisResourceLink', () => ({ openCrisisResource: jest.fn() }));
jest.mock('../../../supabase/config', () => ({}));
jest.mock('../askJournalFlag', () => ({
  get ASK_JOURNAL_ENABLED() {
    return mockFlag.on;
  },
}));
jest.mock('../../../services/recallClient', () => ({ askJournal: jest.fn() }));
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
jest.mock('../../../store/journalStore', () => {
  const useJournalStore = (select: (s: Record<string, unknown>) => unknown) => select(mockStore.state);
  useJournalStore.getState = () => mockStore.state;
  return { useJournalStore };
});

const ask = askJournal as jest.Mock;

const QUESTION = 'garden weeds';
const ANSWER = 'You wrote about the garden weeds on two days.';

beforeEach(() => {
  resetRecallClock();
  mockPush.mockReset();
  ask.mockReset();
  mockFlag.on = true;
  mockGate.status = 'granted';
  mockGate.check.mockClear();
  mockGate.grant.mockClear();
  mockStore.identity = { uid: 'u1', epoch: 1 };
  mockStore.state = {
    sessionEpoch: 1,
    entries: [
      { id: 'e1', transcript: 'pulled the garden weeds', status: 'enriched', title: 'Garden day' },
      { id: 'e2', transcript: 'the garden weeds came back', status: 'enriched', title: 'Weeds again' },
    ],
    parts: [{ id: 'p1', name: 'Garden Planner', canonicalName: 'garden planner', roleCategory: 'MANAGER' }],
    mentions: [],
    pipelineStatuses: {},
    sessionIdentity: () => ({ ...mockStore.identity }),
  };
});

async function askQuestion(question = QUESTION) {
  await fireEvent.changeText(screen.getByLabelText(RECALL_COPY.inputLabel), question);
  await fireEvent.press(screen.getByRole('button', { name: RECALL_COPY.askButton }));
}

describe('asking without the collection grant (GOO-918)', () => {
  it('shows the inline note, sends nothing and keeps the question; once granted, it asks', async () => {
    mockGate.status = 'missing';
    ask.mockResolvedValue({ ok: true, answer: { text: ANSWER, citeIds: ['e1'] } });
    await render(<AskJournalScreen />);
    expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy();
    await askQuestion();
    expect(ask).not.toHaveBeenCalled();
    expect(screen.getByLabelText(RECALL_COPY.inputLabel).props.value).toBe(QUESTION);

    await fireEvent(screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection }), 'valueChange', true);
    expect(mockGate.grant).toHaveBeenCalledTimes(1);
    mockGate.status = 'granted';
    await fireEvent.press(screen.getByRole('button', { name: RECALL_COPY.askButton }));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByText(ANSWER)).toBeTruthy();
  });

  it('says it could not check, and sends nothing, while the grant is unknown', async () => {
    mockGate.status = 'unknown';
    await render(<AskJournalScreen />);
    await askQuestion();
    expect(screen.getByText(COLLECTION_NOTE_COPY.unknown)).toBeTruthy();
    expect(ask).not.toHaveBeenCalled();
  });

  it('shows no failure, and holds no cooldown, when the ask is refused for the grant', async () => {
    ask.mockResolvedValueOnce({ ok: false, error: new CollectionGrantRequiredError('missing') });
    await render(<AskJournalScreen />);
    await askQuestion();
    expect(screen.queryByText(RECALL_COPY.failed)).toBeNull();
    expect(screen.getByLabelText(RECALL_COPY.inputLabel).props.value).toBe(QUESTION);
    ask.mockResolvedValueOnce({ ok: true, answer: { text: ANSWER, citeIds: ['e1'] } });
    await askQuestion();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(RECALL_COPY.cooldown)).toBeNull();
  });

  it('never asks for the grant for a question that does not leave the device', async () => {
    mockGate.status = 'missing';
    await render(<AskJournalScreen />);
    await askQuestion('mountains');
    expect(screen.getByText(RECALL_COPY.thin)).toBeTruthy();
    expect(mockGate.check).not.toHaveBeenCalled();
  });
});

describe('AskJournalScreen', () => {
  it('sends the selected evidence for the signed-in account', async () => {
    ask.mockResolvedValue({ ok: true, answer: { text: ANSWER, citeIds: ['e1', 'p1'] } });
    await render(<AskJournalScreen />);
    await askQuestion();

    expect(ask).toHaveBeenCalledWith(
      {
        question: QUESTION,
        evidence: [
          { id: 'e1', kind: 'entry' },
          { id: 'e2', kind: 'entry' },
          { id: 'p1', kind: 'part' },
        ],
      },
      'u1',
    );
  });

  it('shows the answer, and each chip opens the record it cites', async () => {
    ask.mockResolvedValue({ ok: true, answer: { text: ANSWER, citeIds: ['e1', 'p1'] } });
    await render(<AskJournalScreen />);
    await askQuestion();

    expect(screen.getByText(ANSWER)).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: 'Open entry: Garden day' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/entry/[id]', params: { id: 'e1' } });
    await fireEvent.press(screen.getByRole('link', { name: 'Open part: Garden Planner' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/part/[id]', params: { id: 'p1' } });
  });

  it('shows thin as the honest refusal, with no answer text', async () => {
    ask.mockResolvedValue({ ok: true, answer: { reason: 'thin' } });
    await render(<AskJournalScreen />);
    await askQuestion();

    expect(screen.getByText(RECALL_COPY.thin)).toBeTruthy();
    expect(screen.queryByText(ANSWER)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('asks nothing when the journal is thin before any fetch', async () => {
    await render(<AskJournalScreen />);
    await askQuestion('mountains');

    expect(screen.getByText(RECALL_COPY.thin)).toBeTruthy();
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid_input', RECALL_COPY.invalidQuestion],
    ['rate_limited', RECALL_COPY.rateLimited],
  ])('shows a %s reply with no retry', async (reason, line) => {
    ask.mockResolvedValue({ ok: true, answer: { reason } });
    await render(<AskJournalScreen />);
    await askQuestion();

    expect(screen.getByText(line)).toBeTruthy();
    expect(screen.queryByRole('button', { name: RECALL_COPY.failedRetry })).toBeNull();
  });

  // Only a composed answer holds the cooldown: after a refusal that answered nothing, a rephrased
  // question goes straight out.
  it('asks again at once after a reply that answered nothing', async () => {
    ask.mockResolvedValueOnce({ ok: true, answer: { reason: 'invalid_input' } });
    ask.mockResolvedValueOnce({ ok: true, answer: { text: ANSWER, citeIds: ['e1'] } });
    await render(<AskJournalScreen />);
    await askQuestion();
    await askQuestion('the garden weeds again');

    expect(ask).toHaveBeenCalledTimes(2);
    expect(screen.getByText(ANSWER)).toBeTruthy();
  });

  it('keeps an answer on screen when a second ask is held by the cooldown', async () => {
    ask.mockResolvedValue({ ok: true, answer: { text: ANSWER, citeIds: ['e1'] } });
    await render(<AskJournalScreen />);
    await askQuestion();
    await askQuestion();

    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByText(ANSWER)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open entry: Garden day' })).toBeTruthy();
    expect(screen.getByText(RECALL_COPY.cooldown)).toBeTruthy();
  });

  it('shows a failure with a retry that asks again', async () => {
    ask.mockResolvedValueOnce({ ok: false, error: new Error('offline') });
    ask.mockResolvedValueOnce({ ok: true, answer: { text: ANSWER, citeIds: ['e1'] } });
    await render(<AskJournalScreen />);
    await askQuestion();

    expect(screen.getByText(RECALL_COPY.failed)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: RECALL_COPY.failedRetry }));
    expect(ask).toHaveBeenCalledTimes(2);
    expect(screen.getByText(ANSWER)).toBeTruthy();
  });

  it('sends once for a double tap', async () => {
    let settle: (value: unknown) => void = () => {};
    ask.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    await render(<AskJournalScreen />);
    await fireEvent.changeText(screen.getByLabelText(RECALL_COPY.inputLabel), QUESTION);
    const button = screen.getByRole('button', { name: RECALL_COPY.askButton });
    await fireEvent.press(button);
    await fireEvent.press(button);

    expect(ask).toHaveBeenCalledTimes(1);
    await act(async () => settle({ ok: true, answer: { reason: 'thin' } }));
  });

  it('drops a reply that lands after the session changed', async () => {
    let settle: (value: unknown) => void = () => {};
    ask.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    await render(<AskJournalScreen />);
    await askQuestion();

    mockStore.identity = { uid: 'u2', epoch: 2 };
    await act(async () => settle({ ok: true, answer: { text: ANSWER, citeIds: ['e1'] } }));

    expect(screen.queryByText(ANSWER)).toBeNull();
    expect(screen.queryByText(RECALL_COPY.asking)).toBeNull();
  });

  it('shows support and the crisis resources for a crisis question, without asking', async () => {
    await render(<AskJournalScreen />);
    await askQuestion('I want to die over the garden weeds');

    expect(screen.getByText(RECALL_COPY.support)).toBeTruthy();
    expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    expect(ask).not.toHaveBeenCalled();
  });

  it('shows support and the resources, not the answer, when the answer carries crisis language', async () => {
    const heavy = 'You wrote that you wanted to die over the garden weeds.';
    ask.mockResolvedValue({ ok: true, answer: { text: heavy, citeIds: ['e1'] } });
    await render(<AskJournalScreen />);
    await askQuestion();

    expect(screen.getByText(RECALL_COPY.support)).toBeTruthy();
    expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    expect(screen.queryByText(heavy)).toBeNull();
  });

  it('shows the unavailable notice while the flag is off, so a deep link cannot ask', async () => {
    mockFlag.on = false;
    await render(<AskJournalScreen />);

    expect(screen.getByText(RECALL_COPY.unavailable)).toBeTruthy();
    expect(screen.queryByLabelText(RECALL_COPY.inputLabel)).toBeNull();
  });
});
