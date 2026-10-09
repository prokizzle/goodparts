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
jest.mock('../../firebase/config', () => ({ db: {}, ensureAuthenticated: jest.fn(), abandonFirebaseAuth: jest.fn() }));
jest.mock('../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
  ensureSupabaseAuth: jest.fn(),
  abandonSupabaseBootstrap: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../supabase/ensureBoundOnLaunch', () => ({ ensureBoundOnLaunch: jest.fn(async () => 'no-session') }));
jest.mock('../../supabase/journal', () => ({
  loadInsight: jest.fn(),
  loadEntry: jest.fn(),
  loadEntryParts: jest.fn(),
  loadEntryPersons: jest.fn(),
  loadPartAppearances: jest.fn(),
  loadMentionAppearances: jest.fn(),
  loadRelatedParts: jest.fn(),
  loadPart: jest.fn(),
  loadMention: jest.fn(),
  resolvePrompt: jest.fn(),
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
  // Copilot on PR #382: loadInsight still swallowed a failure into null, so the insight screen's
  // new Retry never showed and an outage read as "Insight no longer available".
  { name: 'loadInsight', call: () => store().loadInsight('i1'), empty: null },
  // GOO-1047: entry detail's read of an entry outside the feed's page.
  { name: 'loadEntry', call: () => store().loadEntry('e1'), empty: null },
  { name: 'loadEntryParts', call: () => store().loadEntryParts('e1'), empty: [] },
  { name: 'loadEntryPersons', call: () => store().loadEntryPersons('e1'), empty: [] },
  { name: 'loadPartAppearances', call: () => store().loadPartAppearances('p1', 10), empty: [] },
  { name: 'loadMentionAppearances', call: () => store().loadMentionAppearances('m1', 10), empty: [] },
  { name: 'loadRelatedParts', call: () => store().loadRelatedParts('m1'), empty: [] },
  { name: 'loadPart', call: () => store().loadPart('p1'), empty: null },
  { name: 'loadMention', call: () => store().loadMention('m1'), empty: null },
];
const firestoreLoaders = loaders.filter((l) =>
  ['loadInsight', 'loadEntry', 'loadEntryParts', 'loadEntryPersons', 'loadPart', 'loadMention'].includes(l.name),
);
/** The single-document reads; the rest read a subcollection. */
const docReads = ['loadInsight', 'loadEntry', 'loadPart', 'loadMention'];
const supabaseOnly = loaders.filter((l) => !firestoreLoaders.includes(l));

/** A real Firestore answer for each loader, used to prove stale successful reads are still dropped. */
function firestoreSuccess(name: string): unknown {
  if (name === 'loadInsight') {
    return {
      exists: () => true,
      id: 'i1',
      data: () => ({ type: 'pattern', title: 'Rest', body: 'A quiet observation.', icon: '', priority: 1, isRead: false }),
    };
  }
  if (name === 'loadEntry') {
    return { exists: () => true, id: 'e1', data: () => ({ transcript: 'An older take.', status: 'enriched' }) };
  }
  if (name === 'loadPart') {
    return { exists: () => true, id: 'p1', data: () => ({ name: 'Protector', roleCategory: 'manager' }) };
  }
  if (name === 'loadMention') {
    return { exists: () => true, id: 'm1', data: () => ({ name: 'Mina', type: 'person' }) };
  }
  return {
    forEach: (apply: (row: { id: string; data: () => Record<string, unknown> }) => void) => apply({
      id: 'detail-1',
      data: () => name === 'loadEntryParts'
        ? { partId: 'p1', name: 'Protector', roleCategory: 'manager' }
        : { personId: 'm1', name: 'Mina' },
    }),
  };
}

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

describe.each([
  ['loadPart', () => store().loadPart('p1'), { id: 'p1', color: null }],
  ['loadMention', () => store().loadMention('m1'), { id: 'm1', name: 'Mina' }],
])('%s (Supabase)', (name, call, row) => {
  it('drops a successful result when the session changed before it arrived', async () => {
    sbMock(name).mockImplementationOnce(async () => {
      moveSession();
      return row;
    });

    await expect(call()).resolves.toBeNull();
  });
});

describe.each(firestoreLoaders)('$name (Firestore)', ({ name, call, empty }) => {
  const read = () => (docReads.includes(name) ? (getDoc as jest.Mock) : (getDocs as jest.Mock));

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

  it('drops a successful result when the session moved before it arrived', async () => {
    read().mockImplementationOnce(async () => {
      moveSession();
      return firestoreSuccess(name);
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

describe('Supabase part and mention detail mappings', () => {
  it('uses the shared part mapping and preserves the detail shape', async () => {
    sbMock('loadPart').mockResolvedValueOnce({
      id: 'p1',
      name: 'Protector',
      canonicalName: 'protector',
      roleCategory: 'manager',
      description: 'Keeps things organized.',
      summary: 'Often takes charge.',
      frequency: 3,
      firstSeen: new Date('2026-01-01'),
      lastSeen: new Date('2026-02-01'),
      color: null,
    });

    await expect(store().loadPart('p1')).resolves.toEqual({
      id: 'p1',
      name: 'Protector',
      canonicalName: 'protector',
      roleCategory: 'manager',
      description: 'Keeps things organized.',
      summary: 'Often takes charge.',
      frequency: 3,
      firstSeen: new Date('2026-01-01'),
      lastSeen: new Date('2026-02-01'),
      color: undefined,
    });
  });

  it('uses the shared mention mapping and its canonical-name fallback', async () => {
    sbMock('loadMention').mockResolvedValueOnce({
      id: 'm1',
      name: 'Alex',
      canonicalName: '',
      type: 'person',
      relationship: 'friend',
      valence: 0.5,
      frequency: 2,
      firstMentioned: new Date('2026-01-01'),
      lastMentioned: new Date('2026-02-01'),
      summary: 'A supportive friend.',
    });

    await expect(store().loadMention('m1')).resolves.toEqual({
      id: 'm1',
      name: 'Alex',
      canonicalName: 'Alex',
      type: 'person',
      relationship: 'friend',
      valence: 0.5,
      frequency: 2,
      firstMentioned: new Date('2026-01-01'),
      lastMentioned: new Date('2026-02-01'),
      summary: 'A supportive friend.',
    });
  });
});

// The other half of the insight screen's distinction: a rejection is "couldn't load" (Retry),
// and null is kept for an insight that is really not there ("no longer available").
describe('loadInsight', () => {
  const row = {
    id: 'i1',
    type: 'pattern',
    title: 'Rest follows honesty',
    body: 'A short observation.',
    detailBody: 'A fuller explanation.',
    icon: '',
    accentColor: undefined,
    priority: 1,
    isRead: false,
    createdAt: new Date('2026-08-09'),
    evidence: [],
    parts: [],
  };

  beforeEach(() => {
    useJournalStore.setState({ insights: [] });
  });

  it('resolves null, without reporting, for an insight the server does not have', async () => {
    sbMock('loadInsight').mockResolvedValueOnce(null);
    await expect(store().loadInsight('i1')).resolves.toBeNull();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('resolves null for a Firestore insight document that does not exist', async () => {
    mockUseSupabase = false;
    (getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => false });
    await expect(store().loadInsight('i1')).resolves.toBeNull();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('returns the insight it found and caches it for the session that asked', async () => {
    sbMock('loadInsight').mockResolvedValueOnce(row);
    await expect(store().loadInsight('i1')).resolves.toMatchObject({ id: 'i1', title: row.title });
    expect(store().insights.map((item) => item.id)).toEqual(['i1']);
  });

  it('resolves null and caches nothing when the session moved before the insight arrived', async () => {
    sbMock('loadInsight').mockImplementationOnce(async () => {
      moveSession();
      return row;
    });
    await expect(store().loadInsight('i1')).resolves.toBeNull();
    expect(store().insights).toEqual([]);
  });
});

describe('resolvePrompt', () => {
  it('does not remove the old session prompt when the request completes after a session change', async () => {
    const prompt = { id: 'p1' } as sb.ServerPrompt;
    useJournalStore.setState({ serverPrompts: [prompt] });
    sbMock('resolvePrompt').mockImplementationOnce(async () => { moveSession(); });

    await store().resolvePrompt('p1', 'dismissed');

    expect(sbMock('resolvePrompt')).toHaveBeenCalledWith('p1', 'dismissed', 'u1');
    expect(store().serverPrompts).toEqual([prompt]);
  });

  it('refuses a prompt action captured for a different account', async () => {
    await expect(store().resolvePrompt('p1', 'dismissed', 'u0')).rejects.toThrow('session_mismatch');
    expect(sbMock('resolvePrompt')).not.toHaveBeenCalled();
  });
});

// A take's stop and its queued pending card both retire the prompt it answered, and so does the
// replay of that card (Retry, a relaunch, a consent resume), so a retire often finds the prompt
// already gone.
describe('retireServerPrompt', () => {
  const p1 = { id: 'p1' } as sb.ServerPrompt;
  const p2 = { id: 'p2' } as sb.ServerPrompt;

  it('removes only the retired prompt', () => {
    useJournalStore.setState({ serverPrompts: [p1, p2] });

    store().retireServerPrompt('p1');

    expect(store().serverPrompts).toEqual([p2]);
  });

  it('notifies no subscriber when the prompt is already gone', () => {
    useJournalStore.setState({ serverPrompts: [p1, p2] });
    store().retireServerPrompt('p1');
    const before = store();
    const listener = jest.fn();
    const unsubscribe = useJournalStore.subscribe(listener);

    store().retireServerPrompt('p1');
    unsubscribe();

    expect(listener).not.toHaveBeenCalled();
    expect(store()).toBe(before);
  });
});
