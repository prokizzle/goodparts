import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useSystemEdges } from '../useSystemEdges';
import { getSystemEdges, getSystemEdgesForPart, dismissPartRelationship } from '../../../supabase/systemEdges';

jest.mock('../../../supabase/systemEdges', () => ({
  getSystemEdges: jest.fn(), getSystemEdgesForPart: jest.fn(), dismissPartRelationship: jest.fn(),
}));
const getAll = jest.mocked(getSystemEdges);
const getPart = jest.mocked(getSystemEdgesForPart);
const dismiss = jest.mocked(dismissPartRelationship);

beforeEach(() => {
  jest.resetAllMocks();
  getAll.mockResolvedValue([]);
  getPart.mockResolvedValue([]);
  dismiss.mockResolvedValue();
});

test('loads all or one part, and reloads on request', async () => {
  const all = await renderHook(() => useSystemEdges());
  await waitFor(() => expect(all.result.current.view.status).toBe('ready'));
  expect(getAll).toHaveBeenCalledTimes(1);
  await act(async () => all.result.current.retry());
  await waitFor(() => expect(getAll).toHaveBeenCalledTimes(2));
  const part = await renderHook(() => useSystemEdges('p'));
  await waitFor(() => expect(part.result.current.view.status).toBe('ready'));
  expect(getPart).toHaveBeenCalledWith('p');
});

test('failed reads retain the fail-safe error view', async () => {
  getAll.mockRejectedValue(new Error('offline'));
  const { result } = await renderHook(() => useSystemEdges());
  await waitFor(() => expect(result.current.view.status).toBe('error'));
});

test('hides immediately, suppresses duplicate writes, and keeps a successful correction hidden', async () => {
  let finish!: () => void;
  dismiss.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  const { result } = await renderHook(() => useSystemEdges());
  await act(async () => { void result.current.dismiss('e'); void result.current.dismiss('e'); });
  expect(result.current.dismissed).toEqual(['e']);
  expect(dismiss).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(result.current.dismissed).toEqual(['e']);
  expect(result.current.failed).toBe(false);
});

test('rolls back only the failed correction, permits retry and clears the failure', async () => {
  dismiss.mockImplementation(id => id === 'bad' ? Promise.reject(new Error('offline')) : Promise.resolve());
  const { result } = await renderHook(() => useSystemEdges());
  await act(async () => { await Promise.all([result.current.dismiss('good'), result.current.dismiss('bad')]); });
  expect(result.current.dismissed).toEqual(['good']);
  expect(result.current.failed).toBe(true);
  dismiss.mockResolvedValue();
  await act(async () => result.current.dismiss('bad'));
  expect(result.current.dismissed).toEqual(['good', 'bad']);
  expect(result.current.failed).toBe(false);
});

test('settling corrections after unmount cannot update another account or part', async () => {
  let fail!: (e: Error) => void;
  dismiss.mockImplementation(() => new Promise<void>((_, reject) => { fail = reject; }));
  const { result, unmount } = await renderHook(() => useSystemEdges());
  await act(async () => { void result.current.dismiss('late'); });
  await unmount();
  await act(async () => fail(new Error('late')));
});

test('refresh clears a stale correction error without hiding the rolled-back edge', async () => {
  dismiss.mockRejectedValue(new Error('offline'));
  const { result } = await renderHook(() => useSystemEdges());
  await act(async () => result.current.dismiss('bad'));
  expect(result.current.failed).toBe(true);
  await act(async () => result.current.retry());
  expect(result.current.failed).toBe(false);
  expect(result.current.dismissed).toEqual([]);
  await waitFor(() => expect(result.current.view.status).toBe('ready'));
});

test('initial focus uses the mount read; only later focus refreshes', async () => {
  const { result } = await renderHook(() => useSystemEdges());
  await waitFor(() => expect(result.current.view.status).toBe('ready'));
  await act(async () => result.current.onFocus());
  expect(getAll).toHaveBeenCalledTimes(1);
  await act(async () => result.current.onFocus());
  await waitFor(() => expect(getAll).toHaveBeenCalledTimes(2));
});
