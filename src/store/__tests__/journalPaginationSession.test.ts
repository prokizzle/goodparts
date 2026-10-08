import { useJournalStore } from '../journalStore';
import { loadMoreEntries } from '../../supabase/journal';

jest.mock('../../firebase/config', () => ({}));
jest.mock('firebase/firestore', () => ({}));
jest.mock('../../supabase/config', () => ({ USE_SUPABASE: true }));
jest.mock('../../supabase/auth', () => ({}));
jest.mock('../../supabase/ensureBoundOnLaunch', () => ({ ensureBoundOnLaunch: jest.fn(async () => 'no-session') }));
jest.mock('../../supabase/journal', () => ({ loadMoreEntries: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../services/onboardingProfile', () => ({}));

it('keeps the new account pagination locked when the previous account page completes', async () => {
  const entries = [{ id: 'tail', createdAtIso: '2026-09-13T00:00:00Z' }] as unknown as ReturnType<typeof useJournalStore.getState>['entries'];
  let finishOld!: (rows: []) => void;
  let finishNew!: (rows: []) => void;
  jest.mocked(loadMoreEntries)
    .mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve; }));
  useJournalStore.setState({ uid: 'a', sessionEpoch: 1, entries, hasMoreEntries: true, isLoadingMore: false });
  const oldPage = useJournalStore.getState().loadMoreEntries();
  useJournalStore.setState({ uid: 'b', sessionEpoch: 2, entries, hasMoreEntries: true, isLoadingMore: false });
  const newPage = useJournalStore.getState().loadMoreEntries();
  finishOld([]);
  await oldPage;
  expect(useJournalStore.getState().isLoadingMore).toBe(true);
  await useJournalStore.getState().loadMoreEntries();
  expect(loadMoreEntries).toHaveBeenCalledTimes(2);
  finishNew([]);
  await newPage;
  expect(useJournalStore.getState().isLoadingMore).toBe(false);
});
