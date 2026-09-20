import * as FS from 'expo-file-system/legacy';
import * as Sentry from '@sentry/react-native';
import { WHISPER_MODEL_BYTES as SIZE, WHISPER_MODEL_URL as URL, WHISPER_MODEL_FILENAME, MODEL_STORAGE_MESSAGE } from '../recordingUtils';

const mockInit = jest.fn();
const mockNetwork = jest.fn();
const mockLoadNetwork = jest.fn();
jest.mock('../expoNetwork', () => ({ loadExpoNetwork: () => mockLoadNetwork() }));
let mockDocumentDirectory: string | null = 'file:///docs/';
jest.mock('whisper.rn', () => ({ initWhisper: (...args: unknown[]) => mockInit(...args) }), { virtual: true });
jest.mock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({
  get documentDirectory() { return mockDocumentDirectory; }, getInfoAsync: jest.fn(), readDirectoryAsync: jest.fn(),
  readAsStringAsync: jest.fn(), writeAsStringAsync: jest.fn(), deleteAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(), getFreeDiskStorageAsync: jest.fn(), createDownloadResumable: jest.fn(),
}));
const fs = FS as unknown as Record<string, jest.Mock>;
const PATH = `file:///docs/whisper/${WHISPER_MODEL_FILENAME}`;
const STATE = 'file:///docs/whisper/download-state.json';
let model: typeof import('../whisperModel');
let files: Map<string, { exists: boolean; size?: number }>;
let download: jest.Mock;
let pause: jest.Mock;
let transcribe: jest.Mock;
let dev: boolean;

beforeEach(() => {
  mockDocumentDirectory = 'file:///docs/';
  mockNetwork.mockReset().mockResolvedValue({ type: 'WIFI', isConnected: true });
  mockLoadNetwork.mockReturnValue({ getNetworkStateAsync: mockNetwork });
  jest.useFakeTimers();
  jest.clearAllMocks();
  dev = __DEV__;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.isolateModules(() => { model = require('../whisperModel'); });
  files = new Map([['file:///docs/whisper', { exists: true }]]);
  fs.getInfoAsync.mockImplementation(async (path: string) => files.get(path) ?? { exists: false });
  fs.deleteAsync.mockImplementation(async (path: string) => { files.delete(path); });
  fs.readDirectoryAsync.mockResolvedValue([]);
  fs.makeDirectoryAsync.mockResolvedValue(undefined);
  fs.getFreeDiskStorageAsync.mockResolvedValue(1e10);
  fs.writeAsStringAsync.mockResolvedValue(undefined);
  fs.readAsStringAsync.mockResolvedValue(JSON.stringify({ url: URL, fileUri: PATH, resumeData: 'resume' }));
  download = jest.fn(async () => { files.set(PATH, { exists: true, size: SIZE }); return { uri: PATH, status: 200 }; });
  pause = jest.fn().mockResolvedValue({ resumeData: 'resume' });
  fs.createDownloadResumable.mockImplementation(() => ({ downloadAsync: download, pauseAsync: pause }));
  transcribe = jest.fn(() => ({ promise: Promise.resolve({ result: 'Hello.' }) }));
  mockInit.mockReset().mockResolvedValue({ transcribe });
});
afterEach(() => { Object.defineProperty(global, '__DEV__', { value: dev, configurable: true }); jest.restoreAllMocks(); jest.useRealTimers(); });
async function finish(p: Promise<unknown>) {
  const outcome = p.then(value => ({ value }), error => ({ error }));
  await jest.runAllTimersAsync();
  return outcome;
}
function resume(size?: number) {
  files.set(STATE, { exists: true });
  files.set(PATH, { exists: true, size });
}

it('validates cache size, shares preparation, releases and reinitializes', async () => {
  expect(await model.isWhisperModelDownloaded()).toBe(false);
  files.set(PATH, { exists: true, size: 12 });
  expect(await model.isWhisperModelDownloaded()).toBe(false);
  files.set(PATH, { exists: true, size: SIZE });
  const progress = jest.fn();
  const engine = model.createWhisperTranscriber();
  expect(await engine.isReady()).toBe(true);
  await Promise.all([engine.prepare(progress), model.ensureContext()]);
  expect(mockInit).toHaveBeenCalledTimes(1);
  expect(progress).toHaveBeenLastCalledWith(1);
  await engine.prepare();
  expect(mockInit).toHaveBeenCalledTimes(1);
  expect(await engine.transcribe('take.wav', { language: 'en' })).toBe('Hello.');
  expect(transcribe).toHaveBeenCalledWith('take.wav', { language: 'en' });
  engine.release();
  await engine.prepare();
  expect(mockInit).toHaveBeenCalledTimes(2);
});

it('downloads, reports bounded progress, and only purges obsolete model files', async () => {
  fs.readDirectoryAsync.mockResolvedValue(['ggml-old.bin', WHISPER_MODEL_FILENAME, 'recording-1.wav']);
  const progress = jest.fn();
  fs.createDownloadResumable.mockImplementation((_url, _path, _options, report) => {
    report({ totalBytesWritten: 1, totalBytesExpectedToWrite: 0 });
    report({ totalBytesWritten: -1, totalBytesExpectedToWrite: 10 });
    report({ totalBytesWritten: 5, totalBytesExpectedToWrite: 10 });
    report({ totalBytesWritten: 20, totalBytesExpectedToWrite: 10 });
    return { downloadAsync: download, pauseAsync: pause };
  });
  await model.ensureContext(progress);
  expect(progress.mock.calls.map(([p]) => p)).toEqual([0, 0, 0.5, 1, 1]);
  expect(fs.deleteAsync).toHaveBeenCalledWith('file:///docs/whisper/ggml-old.bin', { idempotent: true });
  expect(fs.deleteAsync).not.toHaveBeenCalledWith(PATH, expect.anything());
});

it.each([new Error('listener'), 'listener'])('isolates progress callback failures: %s', async error => {
  Object.defineProperty(global, '__DEV__', { value: error instanceof Error, configurable: true });
  await model.ensureContext(() => { throw error; });
  expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'downloadProgress' } });
});

it.each(['missing-dir', 'list-failure', 'delete-failure', 'state-clear-failure'])('cleanup cannot block a usable model: %s', async failure => {
  if (failure === 'missing-dir') files.delete('file:///docs/whisper');
  if (failure === 'list-failure') fs.readDirectoryAsync.mockRejectedValue(new Error('io'));
  if (failure === 'delete-failure') {
    fs.readDirectoryAsync.mockResolvedValue(['ggml-old.bin']);
    fs.deleteAsync.mockRejectedValue(new Error('io'));
  }
  if (failure === 'state-clear-failure') {
    files.set(PATH, { exists: true, size: SIZE });
    files.set(STATE, { exists: true });
    fs.deleteAsync.mockRejectedValue(new Error('io'));
  }
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
});

it.each(['url', 'path', 'missing', 'empty', 'invalid', 'valid', 'size-unknown'])('handles persisted resume state: %s', async kind => {
  resume(kind === 'size-unknown' ? undefined : 12);
  if (kind === 'url' || kind === 'path') fs.readAsStringAsync.mockResolvedValue(JSON.stringify({ url: kind === 'url' ? 'old' : URL, fileUri: kind === 'path' ? 'old' : PATH, resumeData: 'resume' }));
  if (kind === 'missing') files.delete(PATH);
  if (kind === 'empty') files.set(PATH, { exists: true, size: 0 });
  if (kind === 'invalid') fs.readAsStringAsync.mockResolvedValue('broken json');
  await model.ensureContext();
  expect(fs.createDownloadResumable.mock.calls[0][4]).toBe(['valid', 'size-unknown'].includes(kind) ? 'resume' : undefined);
});

it.each([404, 302, 199, 503, undefined])('rejects HTTP bodies instead of loading them: %s', async status => {
  download.mockResolvedValue({ uri: PATH, status });
  const result = await finish(model.ensureContext());
  expect(result).toHaveProperty('error');
  expect(mockInit).not.toHaveBeenCalled();
  expect(download).toHaveBeenCalledTimes(status === 503 || status === undefined ? 4 : 1);
  expect(fs.deleteAsync).toHaveBeenCalledWith(PATH, { idempotent: true });
});

it.each(['missing', 'empty', 'oversized', 'partial', 'pause-fails'])('retries incomplete bodies safely: %s', async kind => {
  download.mockImplementationOnce(async () => {
    if (kind !== 'missing') files.set(PATH, { exists: true, size: kind === 'empty' ? 0 : kind === 'oversized' ? SIZE + 1 : 10 });
    return { uri: PATH, status: 206 };
  });
  if (kind === 'pause-fails') pause.mockRejectedValue(new Error('ended'));
  expect(await finish(model.ensureContext())).toHaveProperty('value');
  expect(download).toHaveBeenCalledTimes(2);
  expect(fs.createDownloadResumable.mock.calls[1][4]).toBe(kind === 'partial' ? 'resume' : undefined);
});

it.each(['resume', 'no-resume', 'pause-fails', 'write-fails', 'no-uri'])('recovers a failed transfer: %s', async kind => {
  if (kind === 'no-uri') download.mockResolvedValueOnce(undefined);
  else download.mockRejectedValueOnce(new Error('Network request failed'));
  if (kind === 'no-resume') pause.mockResolvedValue(undefined);
  if (kind === 'pause-fails') pause.mockRejectedValue(new Error('ended'));
  if (kind === 'write-fails') fs.writeAsStringAsync.mockRejectedValue(new Error('io'));
  const outcome = await finish(model.ensureContext());
  expect(outcome).toHaveProperty(kind === 'no-uri' ? 'error' : 'value');
  expect(download).toHaveBeenCalledTimes(kind === 'no-uri' ? 1 : 2);
});

it.each(['network string', 'ENOSPC'])('reports exhausted transfer failures honestly: %s', async message => {
  download.mockRejectedValue(message);
  const result = await finish(model.ensureContext());
  expect(result).toHaveProperty('error', expect.any(Error));
  expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ tags: expect.objectContaining({ flow: 'downloadResume' }) }));
});

it.each(['low-space', 'probe-fails', 'mkdir-full', 'mkdir-low', 'mkdir-other', 'mkdir-probe-fails'])('handles storage admission: %s', async kind => {
  if (kind === 'low-space' || kind === 'mkdir-low') fs.getFreeDiskStorageAsync.mockResolvedValue(0);
  if (kind.includes('probe-fails')) fs.getFreeDiskStorageAsync.mockRejectedValue(new Error('probe'));
  if (kind.startsWith('mkdir')) fs.makeDirectoryAsync.mockRejectedValue(new Error(kind === 'mkdir-full' ? 'ENOSPC' : 'mkdir failed'));
  const result = await finish(model.ensureContext());
  if (kind === 'probe-fails') expect(result).toHaveProperty('value');
  else {
    expect(result).toHaveProperty('error', new Error(kind === 'mkdir-other' || kind === 'mkdir-probe-fails' ? 'mkdir failed' : MODEL_STORAGE_MESSAGE));
    expect(download).not.toHaveBeenCalled();
  }
});

it.each([null, 'bad', {}, { transcribe: 1 }])('refuses an unusable native context: %s', async context => {
  mockInit.mockResolvedValueOnce(context);
  await expect(model.ensureContext()).rejects.toThrow('Could not start transcription');
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
});

it('retries native init once against validated bytes without downloading or deleting them', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  mockInit.mockRejectedValueOnce(new Error('memory pressure'));
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
  expect(mockInit).toHaveBeenCalledTimes(2);
  expect(mockInit).toHaveBeenNthCalledWith(2, { filePath: PATH });
  expect(download).not.toHaveBeenCalled();
  expect(fs.deleteAsync).not.toHaveBeenCalledWith(PATH, expect.anything());
});
it('bounds repeated native failures and preserves the cache for a later retry', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  mockInit.mockRejectedValueOnce(new Error('init')).mockRejectedValueOnce(new Error('init'));
  await expect(model.ensureContext()).rejects.toThrow('init');
  expect(mockInit).toHaveBeenCalledTimes(2);
  expect(files.has(PATH)).toBe(true);
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
  expect(download).not.toHaveBeenCalled();
});

it.each(['absent', 'success', 'reject', 'hang'])('cancels failed native transcription with stop=%s', async kind => {
  files.set(PATH, { exists: true, size: SIZE });
  const stop = kind === 'absent' ? undefined : jest.fn(() => kind === 'hang' ? new Promise(() => {}) : kind === 'reject' ? Promise.reject(new Error('stop failed')) : Promise.resolve());
  transcribe.mockReturnValue({ promise: Promise.reject(new Error('transcribe failed')), stop });
  expect(await finish(model.createWhisperTranscriber().transcribe(PATH, { language: 'en' }))).toHaveProperty('error', new Error('transcribe failed'));
  if (stop) expect(stop).toHaveBeenCalledTimes(1);
  if (kind === 'reject' || kind === 'hang') expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'transcribeStop' } });
});

it('bounds a stalled native transcription and cancels it', async () => {
  const stop = jest.fn();
  transcribe.mockReturnValue({ promise: new Promise(() => {}), stop });
  expect(await finish(model.createWhisperTranscriber().transcribe(PATH, { language: 'en' }))).toHaveProperty('error', new Error('Transcription timed out'));
  expect(stop).toHaveBeenCalled();
});

it('refuses unavailable document storage before native initialization', async () => {
  mockDocumentDirectory = null;
  await expect(model.ensureContext()).rejects.toThrow('Document directory unavailable');
  expect(mockInit).not.toHaveBeenCalled();
  mockDocumentDirectory = 'file:///docs/';
  mockNetwork.mockReset().mockResolvedValue({ type: 'WIFI', isConnected: true });
  mockLoadNetwork.mockReturnValue({ getNetworkStateAsync: mockNetwork });
});

it.each([{ type: 'CELLULAR' }, { type: 'UNKNOWN' }, {}, { type: 'WIFI', isConnected: false }, { type: 'WIFI', isInternetReachable: false }])('defers downloads for %j without deleting a partial', async state => {
  mockNetwork.mockResolvedValue(state);
  files.set(PATH, { exists: true, size: 100 });
  await expect(model.ensureContext()).rejects.toThrow('Connect to Wi-Fi');
  expect(fs.createDownloadResumable).not.toHaveBeenCalled();
  expect(fs.deleteAsync).not.toHaveBeenCalled();
});
it('defers when the network module or reading is unavailable', async () => {
  mockLoadNetwork.mockReturnValue(null);
  await expect(model.ensureContext()).rejects.toThrow('Connect to Wi-Fi');
  mockLoadNetwork.mockReturnValue({ getNetworkStateAsync: mockNetwork });
  mockNetwork.mockRejectedValue(new Error('unavailable'));
  await expect(model.ensureContext()).rejects.toThrow('Connect to Wi-Fi');
  expect(fs.createDownloadResumable).not.toHaveBeenCalled();
});
it('uses a complete cached model without consulting the network', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  mockLoadNetwork.mockReturnValue(null);
  await model.ensureContext();
  expect(mockLoadNetwork).not.toHaveBeenCalled();
});
it('rechecks Wi-Fi before retrying a failed download', async () => {
  mockNetwork.mockResolvedValueOnce({ type: 'WIFI' }).mockResolvedValue({ type: 'CELLULAR' });
  download.mockRejectedValue(new Error('Network request failed'));
  const result = await finish(model.ensureContext());
  expect(result).toHaveProperty('error.message', expect.stringContaining('Connect to Wi-Fi'));
  expect(download).toHaveBeenCalledTimes(1);
});
