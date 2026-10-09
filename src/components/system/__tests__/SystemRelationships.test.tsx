import { fireEvent, render, screen } from '@testing-library/react-native';

import { SystemRelationships } from '../SystemRelationships';
import type { SystemEdge } from '../../../supabase/systemEdgesMapper';

// GOO-979: polarized rows sit under their own heading, apart from what shows up together.

let mockReviewed = true;
let mockBothSidesReviewed = true;
let mockEdges: SystemEdge[] = [];
const mockPush = jest.fn();

jest.mock('../../../data/systemHandoffCopy', () => {
  const actual = jest.requireActual('../../../data/systemHandoffCopy');
  return Object.defineProperty(actual, 'SYSTEM_HANDOFF_COPY_REVIEWED', { get: () => mockReviewed });
});
jest.mock('../../../data/systemBothSidesCopy', () => {
  const actual = jest.requireActual('../../../data/systemBothSidesCopy');
  return Object.defineProperty(actual, 'SYSTEM_BOTH_SIDES_COPY_REVIEWED', { get: () => mockBothSidesReviewed });
});
jest.mock('../../../supabase/config', () => ({ USE_SUPABASE: true }));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: unknown) => unknown) => selector({ uid: 'u1', accountDataGeneration: 0 }),
}));
jest.mock('../useSystemEdges', () => ({
  useSystemEdges: () => ({
    view: { status: 'ready', value: mockEdges }, onFocus: () => {}, dismissed: [], dismiss: jest.fn(), failed: false,
  }),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useFocusEffect: () => {} }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette, 1) }) };
});

const supportive: SystemEdge = {
  id: 'together', type: 'supportive',
  source: { id: 'planner', name: 'The Planner', role: 'MANAGER' },
  target: { id: 'worrier', name: 'The Worried One', role: 'EXILE' },
  entries: [{ id: 'entry-a', createdAt: '2026-10-01T12:00:00Z' }],
};
const polarized: SystemEdge = {
  ...supportive, id: 'apart', type: 'polarized',
  target: { id: 'risk', name: 'The Risk Taker', role: 'FIREFIGHTER' },
};

/** Whether `a` renders above `b`: the tree serialises in screen order. */
const before = (a: string, b: string) => {
  const tree = JSON.stringify(screen.toJSON());
  return tree.indexOf(a) >= 0 && tree.indexOf(a) < tree.indexOf(b);
};

beforeEach(() => {
  mockPush.mockClear();
  mockReviewed = true;
  mockBothSidesReviewed = true;
  mockEdges = [polarized, supportive];
});

test('the system screen heads each group, together first, with its own rows beneath', async () => {
  await render(<SystemRelationships />);
  expect(screen.getByText('Showing up together')).toBeTruthy();
  expect(screen.getByText('Pulling in different directions')).toBeTruthy();
  expect(before('Showing up together', 'The Planner seems to support The Worried One.')).toBe(true);
  expect(before('The Planner seems to support The Worried One.', 'Pulling in different directions')).toBe(true);
  expect(before('Pulling in different directions', 'The Planner and The Risk Taker seem to pull in different directions.')).toBe(true);
});

test('part detail keeps its one title, and adds group heads only when both groups show', async () => {
  await render(<SystemRelationships partId="planner" />);
  expect(screen.getByText('In your system')).toBeTruthy();
  expect(screen.getByText('Pulling in different directions')).toBeTruthy();
  mockEdges = [supportive];
  await render(<SystemRelationships partId="planner" />);
  expect(screen.getByText('In your system')).toBeTruthy();
  expect(screen.queryByText('Showing up together')).toBeNull();
});

test('before the copy review, polarized rows and their heading stay hidden', async () => {
  mockReviewed = false;
  await render(<SystemRelationships />);
  expect(screen.getByText('Showing up together')).toBeTruthy();
  expect(screen.queryByText('Pulling in different directions')).toBeNull();
});

test('a protector-first row opens the protector Visit with the edge id, never a name', async () => {
  await render(<SystemRelationships />);
  fireEvent.press(screen.getByRole('button', { name: 'Visit The Planner first' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/visit/[partId]', params: { partId: 'planner', edgeId: 'together' } });
});

test('before the copy review no row offers a Visit', async () => {
  mockReviewed = false;
  await render(<SystemRelationships />);
  expect(screen.queryByRole('button', { name: 'Visit The Planner first' })).toBeNull();
});

test('a polarized row opens both sides with the edge id alone', async () => {
  await render(<SystemRelationships />);
  fireEvent.press(screen.getByRole('button', { name: 'Hear both sides' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/both-sides/[edgeId]', params: { edgeId: 'apart' } });
});

test('until the both-sides copy is reviewed, a polarized row offers no action', async () => {
  mockBothSidesReviewed = false;
  await render(<SystemRelationships />);
  expect(screen.getByText('Pulling in different directions')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Hear both sides' })).toBeNull();
});
