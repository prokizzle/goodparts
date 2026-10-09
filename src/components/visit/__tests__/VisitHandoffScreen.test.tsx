import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { StoreApi, UseBoundStore } from 'zustand';

import VisitRoute from '../../../../app/visit/[partId]';
import { useJournalStore } from '../../../store/journalStore';
import { createPartVisit, getPartDepthConsent } from '../../../supabase/journal';
import { getSystemEdgesForPart } from '../../../supabase/systemEdges';
import type { SystemEdge } from '../../../supabase/systemEdgesMapper';
import { UNBLENDING_PROMPTS } from '../../../data/unblendingPrompts';
import { VISIT_COPY } from '../visitCopy';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';

// GOO-979: a Visit opened from a system edge's protector-first action. The route carries the edge
// id, never a name; the opener comes from re-reading the edge, and a gone edge is a plain Visit.
// After the save, the guarded part is offered only on a settled grant, and never started for the
// user. The VisitScreen suite covers the Visit itself; this one covers only what the edge adds.

const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockBothSidesReviewed = true;
let mockParams: { partId: string; edgeId?: string } = { partId: 'part-1', edgeId: 'edge-1' };
let mockReviewed = true;

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: jest.fn(), replace: mockReplace, push: mockPush, canGoBack: () => true }),
}));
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
jest.mock('../../../supabase/config', () => ({ USE_SUPABASE: true }));
jest.mock('../../../supabase/journal', () => ({ createPartVisit: jest.fn(), getPartDepthConsent: jest.fn() }));
jest.mock('../../../supabase/systemEdges', () => ({ getSystemEdgesForPart: jest.fn() }));
jest.mock('../../../data/systemHandoffCopy', () => {
  const actual = jest.requireActual('../../../data/systemHandoffCopy');
  return Object.defineProperty(actual, 'SYSTEM_HANDOFF_COPY_REVIEWED', { get: () => mockReviewed });
});
jest.mock('../../../data/systemBothSidesCopy', () => {
  const actual = jest.requireActual('../../../data/systemBothSidesCopy');
  return Object.defineProperty(actual, 'SYSTEM_BOTH_SIDES_COPY_REVIEWED', { get: () => mockBothSidesReviewed });
});
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ openReflectRecord: jest.fn(), takeInFlight: false, beginRecord: jest.fn() }),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../hooks/useCollectionGrant', () => ({
  useCollectionGrant: () => ({ status: 'granted', check: async () => 'granted', grant: async () => true, granting: false, grantFailed: false }),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../services/crisisResourceLink', () => ({ openCrisisResource: jest.fn() }));
jest.mock('../../../services/openExternalLink', () => ({
  createLinkTaps: () => ({ open: jest.fn(async () => 'system'), cancel: jest.fn() }),
}));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const getConsent = getPartDepthConsent as jest.Mock;
const getEdges = getSystemEdgesForPart as jest.Mock;
const createVisit = createPartVisit as jest.Mock;

const MANAGER_PROMPT = UNBLENDING_PROMPTS.find((p) => p.id === 'unblend-manager-feel')!.text;
const OPENER = 'The Planner may be looking out for The Small One. You can get to know The Planner first.';
const OFFER = 'Visit The Small One too?';
const TOO_BLENDED = 'I’m too blended right now';

const EDGE: SystemEdge = {
  id: 'edge-1', type: 'supportive',
  source: { id: 'part-1', name: 'The Planner', role: 'MANAGER' },
  target: { id: 'small', name: 'The Small One', role: 'EXILE' },
  entries: [],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

async function save() {
  await act(async () => fireEvent.press(screen.getByRole('button', { name: VISIT_COPY.save })));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { partId: 'part-1', edgeId: 'edge-1' };
  mockReviewed = true;
  mockBothSidesReviewed = true;
  store.setState({
    uid: 'u1', sessionEpoch: 0, accountDataGeneration: 0,
    parts: [{ id: 'part-1', name: 'The Planner', canonicalName: 'The Planner', roleCategory: 'manager', summary: '' }],
    loadPart: jest.fn().mockResolvedValue(null),
    sessionIdentity: () => ({ uid: store.getState().uid, epoch: store.getState().sessionEpoch }),
  }, true);
  getEdges.mockReset().mockResolvedValue([EDGE]);
  getConsent.mockReset().mockResolvedValue('granted');
  createVisit.mockReset().mockResolvedValue('visit-1');
});

describe('the opener', () => {
  it('names the guarded part from the re-read edge, above the protector’s own prompt', async () => {
    await render(<VisitRoute />);
    expect(getEdges).toHaveBeenCalledWith('part-1');
    expect(screen.getByText(OPENER)).toBeTruthy();
    expect(screen.getByRole('header', { name: MANAGER_PROMPT })).toBeTruthy();
  });

  it('is quiet while the edge loads: the Visit can be answered meanwhile', async () => {
    const edges = deferred<SystemEdge[]>();
    getEdges.mockReturnValue(edges.promise);
    await render(<VisitRoute />);
    expect(screen.queryByText(OPENER)).toBeNull();
    expect(screen.getByRole('header', { name: MANAGER_PROMPT })).toBeTruthy();
    await act(async () => edges.resolve([EDGE]));
    expect(screen.getByText(OPENER)).toBeTruthy();
  });

  it.each([
    ['gone', () => getEdges.mockResolvedValue([])],
    ['unreadable', () => getEdges.mockRejectedValue(new Error('offline'))],
  ])('leaves a plain Visit when the edge is %s', async (_label, arrange) => {
    arrange();
    await render(<VisitRoute />);
    expect(screen.queryByText(OPENER)).toBeNull();
    expect(screen.getByRole('header', { name: MANAGER_PROMPT })).toBeTruthy();
    await save();
    expect(screen.queryByRole('button', { name: OFFER })).toBeNull();
  });

  it('reads no edge without an edge id, or before the handoff copy is reviewed', async () => {
    mockParams = { partId: 'part-1' };
    await render(<VisitRoute />);
    mockParams = { partId: 'part-1', edgeId: 'edge-1' };
    mockReviewed = false;
    await render(<VisitRoute />);
    expect(getEdges).not.toHaveBeenCalled();
    expect(screen.queryByText(OPENER)).toBeNull();
  });
});

describe('the offer after the Visit', () => {
  it('reads the guarded part’s consent only once saved, and offers it on a grant', async () => {
    await render(<VisitRoute />);
    expect(getConsent).not.toHaveBeenCalled();
    await save();
    expect(getConsent).toHaveBeenCalledWith('small');
    fireEvent.press(screen.getByRole('button', { name: OFFER }));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/visit/[partId]', params: { partId: 'small' } });
  });

  it.each([
    ['not yet given', () => getConsent.mockResolvedValue('not_yet')],
    ['revoked', () => getConsent.mockResolvedValue('revoked')],
    ['unreadable', () => getConsent.mockRejectedValue(new Error('offline'))],
  ])('offers nothing when the guarded part’s consent is %s', async (_label, arrange) => {
    arrange();
    await render(<VisitRoute />);
    await save();
    expect(screen.getByText(VISIT_COPY.savedTitle)).toBeTruthy();
    expect(screen.queryByRole('button', { name: OFFER })).toBeNull();
  });
});

describe('the offer after a note that reads as crisis', () => {
  async function saveNote(note: string) {
    await render(<VisitRoute />);
    await fireEvent.changeText(screen.getByLabelText(VISIT_COPY.noteLabel), note);
    await save();
  }

  it('is withheld: the crisis resources show, and no next part is offered', async () => {
    await saveNote('Honestly I dont want to be here anymore.');
    expect(screen.getByRole('header', { name: CRISIS_RESOURCES.heading })).toBeTruthy();
    expect(screen.queryByRole('button', { name: OFFER })).toBeNull();
  });

  it('stays for a plain note', async () => {
    await saveNote('Busy week, felt tense.');
    expect(screen.queryByRole('header', { name: CRISIS_RESOURCES.heading })).toBeNull();
    expect(screen.getByRole('button', { name: OFFER })).toBeTruthy();
  });
});

describe('the too-blended offer', () => {
  it('opens Self-Finding from a Visit opened from an edge', async () => {
    await render(<VisitRoute />);
    await fireEvent.press(screen.getByRole('button', { name: TOO_BLENDED }));
    expect(mockPush).toHaveBeenCalledWith('/self-finding');
  });

  it('goes once the user starts writing, and stays gone after the save', async () => {
    await render(<VisitRoute />);
    await fireEvent.changeText(screen.getByLabelText(VISIT_COPY.noteLabel), 'a line');
    expect(screen.queryByRole('button', { name: TOO_BLENDED })).toBeNull();
    await save();
    expect(screen.queryByRole('button', { name: TOO_BLENDED })).toBeNull();
  });

  it('goes once the user chooses a word for how they are meeting the part', async () => {
    await render(<VisitRoute />);
    await fireEvent.press(screen.getByRole('radio', { name: 'curious' }));
    expect(screen.queryByRole('button', { name: TOO_BLENDED })).toBeNull();
  });

  it.each([
    ['without an edge', () => { mockParams = { partId: 'part-1' }; }],
    ['when the edge is gone', () => getEdges.mockResolvedValue([])],
    ['before its copy is reviewed', () => { mockBothSidesReviewed = false; }],
  ])('is not offered %s', async (_label, arrange) => {
    arrange();
    await render(<VisitRoute />);
    expect(screen.queryByRole('button', { name: TOO_BLENDED })).toBeNull();
  });
});
