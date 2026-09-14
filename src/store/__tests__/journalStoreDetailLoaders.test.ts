/**
 * Contract of the detail-screen loaders: a real failure rejects (after Sentry), so a screen
 * can show "couldn't load" instead of "not found"; a session that moved mid-flight resolves
 * empty even when the request failed (GOO-556); no uid resolves empty.
 */
let mockUseSupabase = true;

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(() => 'col'),
  doc: jest.fn(() => 'doc'),
  getDocs: jest.fn(),
  getDoc: jest.fn(),
  query: jest.fn(),
  orderBy: jest.fn(),
  limit: jest.fn(),
  addDoc: jest.fn(),
  onSnapshot: jest.fn(),
  updateDoc: jest.fn(),
  Timestamp: { fromDate: jest.fn() },
}));
jest.mock('../../firebase/config', () => ({ db: {}, ensureAuthenticated: jest.fn() }));
jest.mock('../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
  ensureSupabaseAuth: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../supabase/journal', () => ({
  loadEntryParts: jest.fn(),
  loadEntryPersons: jest.fn(),
  loadPartAppearances: jest.fn(),
  loadMentionAppearances: jest.fn(),
  loadRelatedParts: jest.fn(),
  loadPart: jest.fn(),
  loadMention: jest.fn(),
}));
jest.mock('../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  saveOnboardingProfile: jest.fn(),
}));

import * as Sentry from '@sentry/react-native';
import { getDoc, getDocs } from 'firebase/firestore';
import * as sb from '../../supabase/journal';
import { useJournalStore } from '../journalStore';

const offline = new Error('offline');
const store = () => useJournalStore.getState();
/** Moves the session, as an account switch or sign-out would, while a request is in flight. */
const moveSession = () => useJournalStore.setState((s) => ({ sessionEpoch: s.sessionEpoch + 1 }));

type Loader = { name: string; call: () => Promise<unknown>; empty: unknown };
const loaders: Loader[] = [
  { name: 'loadEntryParts', call: () => store().loadEntryParts('e1'), empty: [] },
  { name: 'loadEntryPersons', call: () => store().loadEntryPersons('e1'), empty: [] },
  { name: 'loadPartAppearances', call: () => store().loadPartAppearances('p1', 10), empty: [] },
  { name: 'loadMentionAppearances', call: () => store().loadMentionAppearances('m1', 10), empty: [] },
  { name: 'loadRelatedParts', call: () => store().loadRelatedParts('m1'), empty: [] },
  { name: 'loadPart', call: () => store().loadPart('p1'), empty: null },
  { name: 'loadMention', call: () => store().loadMention('m1'), empty: null },
];
const firestoreLoaders = loaders.filter((l) => ['loadEntryParts', 'loadEntryPersons', 'loadPart', 'loadMention'].includes(l.name));
const supabaseOnly = loaders.filter((l) => !firestoreLoaders.includes(l));

const sbMock = (name: string) => (sb as unknown as Record<string, jest.Mock>)[name];

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSupabase = true;
  useJournalStore.setState({ uid: 'u1', sessionEpoch: 0 });
});

describe.each(loaders)('$name (Supabase)', ({ name, call, empty }) => {
  it('rejects on a real failure, after reporting it', async () => {
    sbMock(name).mockRejectedValueOnce(offline);
    await expect(call()).rejects.toBe(offline);
    expect(Sentry.captureException).toHaveBeenCalledWith(offline, { tags: expect.objectContaining({ flow: name }) });
  });

  it('resolves empty when the session moved before the request failed', async () => {
    sbMock(name).mockImplementationOnce(async () => {
      moveSession();
      throw offline;
    });
    await expect(call()).resolves.toEqual(empty);
  });

  it('resolves empty without a uid, without calling the backend', async () => {
    useJournalStore.setState({ uid: null });
    await expect(call()).resolves.toEqual(empty);
    expect(sbMock(name)).not.toHaveBeenCalled();
  });
});

describe.each(firestoreLoaders)('$name (Firestore)', ({ name, call, empty }) => {
  const read = () => (name === 'loadPart' || name === 'loadMention' ? (getDoc as jest.Mock) : (getDocs as jest.Mock));

  beforeEach(() => {
    mockUseSupabase = false;
  });

  it('rejects on a real failure, after reporting it', async () => {
    read().mockRejectedValueOnce(offline);
    await expect(call()).rejects.toBe(offline);
    expect(Sentry.captureException).toHaveBeenCalledWith(offline, { tags: expect.objectContaining({ flow: name }) });
  });

  it('resolves empty when the session moved before the request failed', async () => {
    read().mockImplementationOnce(async () => {
      moveSession();
      throw offline;
    });
    await expect(call()).resolves.toEqual(empty);
  });
});

describe.each(supabaseOnly)('$name (Firestore, unsupported)', ({ call }) => {
  it('still resolves empty', async () => {
    mockUseSupabase = false;
    await expect(call()).resolves.toEqual([]);
  });
});
