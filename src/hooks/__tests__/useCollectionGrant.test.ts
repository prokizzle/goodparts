import { act, renderHook } from '@testing-library/react-native';
import { useJournalStore } from '../../store/journalStore';
import { collectionGrantStatus, onCollectionGrantRefused } from '../../services/collectionGrant';
import { grantCollectionConsent } from '../../services/collectionConsentActions';
import { onTranscriptionPreferenceLanded } from '../../services/transcriptionPreference';
import { INLINE_CONSENT_CHANNEL, useCollectionGrant } from '../useCollectionGrant';

jest.mock('../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../services/collectionGrant', () => ({
  collectionGrantStatus: jest.fn(),
  onCollectionGrantRefused: jest.fn(),
}));
jest.mock('../../services/collectionConsentActions', () => ({ grantCollectionConsent: jest.fn() }));
jest.mock('../../services/transcriptionPreference', () => ({ onTranscriptionPreferenceLanded: jest.fn() }));

const store = useJournalStore as unknown as jest.Mock;
const status = collectionGrantStatus as jest.Mock;
const grantConsent = grantCollectionConsent as jest.Mock;
const landed = onTranscriptionPreferenceLanded as jest.Mock;
const refused = onCollectionGrantRefused as jest.Mock;

let uid: string | null;
let landedListener: () => void;
let refusedListener: () => void;
const stopLanded = jest.fn();
const stopRefused = jest.fn();

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  jest.clearAllMocks();
  uid = 'u1';
  store.mockImplementation((selector: (s: { uid: string | null }) => unknown) => selector({ uid }));
  status.mockResolvedValue('missing');
  grantConsent.mockResolvedValue(true);
  landed.mockImplementation((listener: () => void) => {
    landedListener = listener;
    return stopLanded;
  });
  refused.mockImplementation((listener: () => void) => {
    refusedListener = listener;
    return stopRefused;
  });
});

it('is checking until the predicate answers, then shows its answer for the signed-in account', async () => {
  const answer = deferred<string>();
  status.mockReturnValue(answer.promise);
  const { result } = await renderHook(() => useCollectionGrant());
  expect(result.current.status).toBe('checking');
  await act(async () => answer.resolve('missing'));
  expect(result.current.status).toBe('missing');
  expect(status).toHaveBeenCalledWith('u1');
});

it('re-checks when a grant write lands and when a backstop refuses a send', async () => {
  const { result } = await renderHook(() => useCollectionGrant());
  status.mockResolvedValue('granted');
  await act(async () => landedListener());
  expect(result.current.status).toBe('granted');
  status.mockResolvedValue('unknown');
  await act(async () => refusedListener());
  expect(result.current.status).toBe('unknown');
});

it('check() resolves with the fresh answer', async () => {
  const { result } = await renderHook(() => useCollectionGrant());
  status.mockResolvedValue('granted');
  let fresh: string | undefined;
  await act(async () => {
    fresh = await result.current.check();
  });
  expect(fresh).toBe('granted');
  expect(result.current.status).toBe('granted');
});

it('grants on the inline channel, without touching the transcription choice, and re-checks', async () => {
  const { result } = await renderHook(() => useCollectionGrant());
  status.mockResolvedValue('granted');
  let granted: boolean | undefined;
  await act(async () => {
    granted = await result.current.grant();
  });
  expect(granted).toBe(true);
  expect(grantConsent).toHaveBeenCalledWith('u1', INLINE_CONSENT_CHANNEL);
  expect(INLINE_CONSENT_CHANNEL).toBe('app_queued_prompt');
  expect(result.current.status).toBe('granted');
  expect(result.current.granting).toBe(false);
  expect(result.current.grantFailed).toBe(false);
});

it('holds the switch while the grant is written, and says when it failed', async () => {
  const write = deferred<boolean>();
  grantConsent.mockReturnValue(write.promise);
  const { result } = await renderHook(() => useCollectionGrant());
  let pending!: Promise<boolean>;
  await act(async () => {
    pending = result.current.grant();
  });
  expect(result.current.granting).toBe(true);
  await act(async () => {
    write.resolve(false);
    await pending;
  });
  expect(result.current.granting).toBe(false);
  expect(result.current.grantFailed).toBe(true);
  expect(result.current.status).toBe('missing');
});

it('shows checking again for a different account, and never an older answer', async () => {
  const { result, rerender } = await renderHook(() => useCollectionGrant());
  expect(result.current.status).toBe('missing');
  const answer = deferred<string>();
  status.mockReturnValue(answer.promise);
  uid = 'u2';
  await rerender({});
  expect(result.current.status).toBe('checking');
  await act(async () => answer.resolve('granted'));
  expect(result.current.status).toBe('granted');
  expect(status).toHaveBeenLastCalledWith('u2');
});

it('keeps only the newest of overlapping checks', async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  status.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const { result } = await renderHook(() => useCollectionGrant());
  await act(async () => landedListener());
  await act(async () => second.resolve('granted'));
  await act(async () => first.resolve('missing'));
  expect(result.current.status).toBe('granted');
});

it('stops listening and sets nothing after it unmounts', async () => {
  const answer = deferred<string>();
  const write = deferred<boolean>();
  status.mockReturnValue(answer.promise);
  grantConsent.mockReturnValue(write.promise);
  const { result, unmount } = await renderHook(() => useCollectionGrant());
  let pending!: Promise<boolean>;
  await act(async () => {
    pending = result.current.grant();
  });
  await unmount();
  expect(stopLanded).toHaveBeenCalled();
  expect(stopRefused).toHaveBeenCalled();
  answer.resolve('granted');
  write.resolve(true);
  await expect(pending).resolves.toBe(true);
});
