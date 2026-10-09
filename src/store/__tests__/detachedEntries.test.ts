/**
 * GOO-1047: an entry entry detail reads by id lives apart from the feed. Inserting it into
 * `entries` would move the paging cursor (the last element's created_at) past every row in
 * between, and the next loadAll would replace it anyway. So it is held in `detachedEntries`, kept
 * current by the reflection and pipeline watchers and by retry, and cleared with the account.
 */
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(), doc: jest.fn(), getDocs: jest.fn(), getDoc: jest.fn(), query: jest.fn(),
  orderBy: jest.fn(), limit: jest.fn(), addDoc: jest.fn(), onSnapshot: jest.fn(), updateDoc: jest.fn(),
  Timestamp: { fromDate: jest.fn() },
}));
jest.mock('../../firebase/config', () => ({ db: {}, ensureAuthenticated: jest.fn(), abandonFirebaseAuth: jest.fn() }));
jest.mock('../../supabase/config', () => ({
  USE_SUPABASE: true,
  ensureSupabaseAuth: jest.fn(),
  abandonSupabaseBootstrap: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../supabase/ensureBoundOnLaunch', () => ({ ensureBoundOnLaunch: jest.fn(async () => 'no-session') }));
jest.mock('../../supabase/journal', () => ({ loadEntry: jest.fn(), reanalyzeEntry: jest.fn() }));
jest.mock('../../services/onboardingProfile', () => ({ getOnboardingProfile: jest.fn(), saveOnboardingProfile: jest.fn() }));
jest.mock('../pipelineWatcher', () => ({ createPipelineWatcher: jest.fn(() => () => {}) }));
jest.mock('../reflectionWatcher', () => ({ createReflectionWatcher: jest.fn(() => () => {}) }));

import * as sb from '../../supabase/journal';
import { createPipelineWatcher } from '../pipelineWatcher';
import { createReflectionWatcher } from '../reflectionWatcher';
import { useJournalStore } from '../journalStore';
import type { FSEntry } from '../journalStoreTypes';
import type { JournalEntry } from '../../data/model';

const loadEntry = sb.loadEntry as jest.Mock;
const store = () => useJournalStore.getState();

const OLD = '0d1e2f30-4152-4637-8899-aabbccddeeff';
const older: JournalEntry = {
  id: OLD,
  transcript: 'An older take.',
  status: 'enriched',
  createdAt: new Date('2026-08-01T10:00:00Z'),
  createdAtIso: '2026-08-01T10:00:00Z',
} as JournalEntry;
const feedEntry = { id: 'feed-1', transcript: 'New.', status: 'enriched', createdAt: new Date('2026-10-09T10:00:00Z') } as FSEntry;

beforeEach(() => {
  jest.clearAllMocks();
  useJournalStore.setState({ uid: 'u1', sessionEpoch: 0, entries: [feedEntry], detachedEntries: {}, isLoading: false });
  jest.spyOn(store(), 'loadAll').mockResolvedValue(undefined);
});

it('holds an entry read by id apart from the feed, leaving the feed and its cursor alone', async () => {
  loadEntry.mockResolvedValue(older);
  await expect(store().loadEntry(OLD)).resolves.toMatchObject({ id: OLD, transcript: 'An older take.' });
  expect(store().detachedEntries[OLD]).toMatchObject({ id: OLD });
  expect(store().entries.map((e) => e.id)).toEqual(['feed-1']);
});

it('does not hold an entry the feed already has', async () => {
  loadEntry.mockResolvedValue({ ...older, id: 'feed-1' });
  await store().loadEntry('feed-1');
  expect(store().detachedEntries).toEqual({});
});

it('drops a held entry the server no longer returns', async () => {
  useJournalStore.setState({ detachedEntries: { [OLD]: { ...older } as FSEntry } });
  loadEntry.mockResolvedValue(null);
  await expect(store().loadEntry(OLD)).resolves.toBeNull();
  expect(store().detachedEntries).toEqual({});
});

it('clears held entries with the account', () => {
  useJournalStore.setState({ detachedEntries: { [OLD]: { ...older } as FSEntry } });
  store().clearAccountScopedState();
  expect(store().detachedEntries).toEqual({});
});

it('applies a late reflection to a held entry', () => {
  useJournalStore.setState({ detachedEntries: { [OLD]: { ...older } as FSEntry } });
  store().watchReflection(OLD, Date.now() + 60_000);
  const { applyReflection } = (createReflectionWatcher as jest.Mock).mock.calls[0][0];
  applyReflection('A kind reflection.');
  expect(store().detachedEntries[OLD].analysis?.reflection).toBe('A kind reflection.');
});

it('re-reads a held entry when its pipeline settles, as well as the feed', async () => {
  useJournalStore.setState({ detachedEntries: { [OLD]: { ...older, status: 'analyzing' } as FSEntry } });
  loadEntry.mockResolvedValue(older);
  store().watchPipeline(OLD);
  const { reloadAll } = (createPipelineWatcher as jest.Mock).mock.calls[0][0];
  await reloadAll();
  expect(store().loadAll).toHaveBeenCalled();
  expect(loadEntry).toHaveBeenCalledWith(OLD);
  expect(store().detachedEntries[OLD].status).toBe('enriched');
});

it('does not read anything extra when the settled entry is in the feed', async () => {
  store().watchPipeline('feed-1');
  const { reloadAll } = (createPipelineWatcher as jest.Mock).mock.calls[0][0];
  await reloadAll();
  expect(loadEntry).not.toHaveBeenCalled();
});

it('re-reads a held entry after a retry', async () => {
  useJournalStore.setState({ detachedEntries: { [OLD]: { ...older, status: 'failed' } as FSEntry } });
  loadEntry.mockResolvedValue({ ...older, status: 'received' });
  await store().retryEntry(OLD);
  expect(sb.reanalyzeEntry).toHaveBeenCalledWith(OLD);
  expect(store().detachedEntries[OLD].status).toBe('received');
});

it('keeps the held entry when a background re-read fails; the screen still has what it showed', async () => {
  useJournalStore.setState({ detachedEntries: { [OLD]: { ...older } as FSEntry } });
  loadEntry.mockRejectedValue(new Error('offline'));
  store().watchPipeline(OLD);
  const { reloadAll } = (createPipelineWatcher as jest.Mock).mock.calls[0][0];
  await expect(reloadAll()).resolves.toBeUndefined();
  expect(store().detachedEntries[OLD]).toMatchObject({ id: OLD });
});
