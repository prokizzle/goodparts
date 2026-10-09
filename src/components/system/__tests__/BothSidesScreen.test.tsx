import { act, fireEvent, render, screen } from '@testing-library/react-native';

import BothSidesRoute from '../../../../app/both-sides/[edgeId]';
import { getSystemEdges } from '../../../supabase/systemEdges';
import type { SystemEdge } from '../../../supabase/systemEdgesMapper';
import { VISIT_COPY } from '../../visit/visitCopy';

// GOO-979: both sides of a polarized pair, one read-only prompt per step. The route carries the
// edge id alone; the names come from re-reading it, and a gone or unreadable edge leaves Back only.

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockCanGoBack = true;
let mockReviewed = true;
let mockBothSidesReviewed = true;

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ edgeId: 'apart' }),
  useRouter: () => ({ back: mockBack, push: mockPush, replace: mockReplace, canGoBack: () => mockCanGoBack }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette, 1) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: unknown) => unknown) => selector({ uid: 'u1', accountDataGeneration: 0 }),
}));
jest.mock('../../../supabase/config', () => ({ USE_SUPABASE: true }));
jest.mock('../../../supabase/systemEdges', () => ({ getSystemEdges: jest.fn() }));
jest.mock('../../../data/systemHandoffCopy', () => {
  const actual = jest.requireActual('../../../data/systemHandoffCopy');
  return Object.defineProperty(actual, 'SYSTEM_HANDOFF_COPY_REVIEWED', { get: () => mockReviewed });
});
jest.mock('../../../data/systemBothSidesCopy', () => {
  const actual = jest.requireActual('../../../data/systemBothSidesCopy');
  return Object.defineProperty(actual, 'SYSTEM_BOTH_SIDES_COPY_REVIEWED', { get: () => mockBothSidesReviewed });
});

const getEdges = getSystemEdges as jest.Mock;

const EDGE: SystemEdge = {
  id: 'apart', type: 'polarized',
  source: { id: 'planner', name: 'The Planner', role: 'MANAGER' },
  target: { id: 'risk', name: 'The Risk Taker', role: 'FIREFIGHTER' },
  entries: [],
};
const PROMPTS = [
  'What does The Planner want for you?',
  'What is The Planner afraid would happen if The Risk Taker got its way?',
  'What does The Risk Taker want for you?',
  'What is The Risk Taker afraid would happen if The Planner got its way?',
  'Anything you want to remember about these two? This is optional.',
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

const backOnly = () => {
  expect(screen.getByRole('button', { name: VISIT_COPY.back })).toBeTruthy();
  expect(screen.queryByRole('header', { name: 'Hear both sides' })).toBeNull();
  expect(screen.queryByText(PROMPTS[0])).toBeNull();
};

beforeEach(() => {
  jest.clearAllMocks();
  mockReviewed = true;
  mockBothSidesReviewed = true;
  mockCanGoBack = true;
  getEdges.mockReset().mockResolvedValue([EDGE]);
});

test('hears the first side first, under the title', async () => {
  await render(<BothSidesRoute />);
  expect(getEdges).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('header', { name: 'Hear both sides' })).toBeTruthy();
  expect(screen.getByText(PROMPTS[0])).toBeTruthy();
  expect(screen.queryByText(PROMPTS[1])).toBeNull();
});

test('Next walks each side in turn to the closing reflection, and Done leaves; nothing is typed or saved', async () => {
  await render(<BothSidesRoute />);
  for (const prompt of PROMPTS.slice(1)) {
    await fireEvent.press(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText(prompt)).toBeTruthy();
  }
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  expect(JSON.stringify(screen.toJSON())).not.toContain('"TextInput"');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(mockBack).toHaveBeenCalledTimes(1);
});

test('is quiet while the edge loads', async () => {
  const edges = deferred<SystemEdge[]>();
  getEdges.mockReturnValue(edges.promise);
  await render(<BothSidesRoute />);
  backOnly();
  await act(async () => edges.resolve([EDGE]));
  expect(screen.getByText(PROMPTS[0])).toBeTruthy();
});

test.each([
  ['gone', () => getEdges.mockResolvedValue([])],
  ['no longer polarized', () => getEdges.mockResolvedValue([{ ...EDGE, type: 'supportive' }])],
  ['unreadable', () => getEdges.mockRejectedValue(new Error('offline'))],
])('leaves Back only when the edge is %s', async (_label, arrange) => {
  arrange();
  await render(<BothSidesRoute />);
  backOnly();
  await fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.back }));
  expect(mockBack).toHaveBeenCalledTimes(1);
});

test.each([
  ['the prompts', () => { mockReviewed = false; }],
  ['its own copy', () => { mockBothSidesReviewed = false; }],
])('reads nothing and shows Back only until %s are reviewed', async (_label, arrange) => {
  arrange();
  await render(<BothSidesRoute />);
  expect(getEdges).not.toHaveBeenCalled();
  backOnly();
});

test('opened by a link, Back leads to the system view', async () => {
  mockCanGoBack = false;
  await render(<BothSidesRoute />);
  await fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.back }));
  expect(mockReplace).toHaveBeenCalledWith('/system');
});

test('offers Self-Finding to a user too blended to hear either side', async () => {
  await render(<BothSidesRoute />);
  await fireEvent.press(screen.getByRole('button', { name: 'I’m too blended right now' }));
  expect(mockPush).toHaveBeenCalledWith('/self-finding');
});

test('offers no Self-Finding before the pair is read', async () => {
  getEdges.mockResolvedValue([]);
  await render(<BothSidesRoute />);
  expect(screen.queryByRole('button', { name: 'I’m too blended right now' })).toBeNull();
});
