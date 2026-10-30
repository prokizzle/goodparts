import * as FS from 'expo-file-system/legacy';
import * as Sentry from '@sentry/react-native';
import { WHISPER_MODEL_BYTES as SIZE, WHISPER_MODEL_URL as URL, WHISPER_MODEL_FILENAME, MODEL_STORAGE_MESSAGE, WHISPER_DOWNLOAD_MAX_ATTEMPTS, WHISPER_DOWNLOAD_HEADROOM_BYTES as HEADROOM } from '../whisperDownloadPolicy';

const mockInit = jest.fn();
import { fileHandle58 } from '../../../test-support/fileHandle58';

const mockFile = jest.fn();
jest.mock('expo-file-system', () => ({ File: function (path: string) { return mockFile(path); }, FileMode: { Append: 'wa' } }));
const mockNetwork = jest.fn();
const mockLoadNetwork = jest.fn();
jest.mock('../expoNetwork', () => ({ loadExpoNetwork: () => mockLoadNetwork() }));
let mockDocumentDirectory: string | null = 'file:///docs/';
jest.mock('whisper.rn', () => ({ initWhisper: (...args: unknown[]) => mockInit(...args) }), { virtual: true });
jest.mock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({
  get documentDirectory() { return mockDocumentDirectory; }, getInfoAsync: jest.fn(), readDirectoryAsync: jest.fn(),
  readAsStringAsync: jest.fn(), writeAsStringAsync: jest.fn(), deleteAsync: jest.fn(), moveAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(), getFreeDiskStorageAsync: jest.fn(), createDownloadResumable: jest.fn(),
}));
const fs = FS as unknown as Record<string, jest.Mock>;
const PATH = `file:///docs/whisper/${WHISPER_MODEL_FILENAME}`;
const SCRATCH = `${PATH}.part`;
const CHUNK = 8 * 1024 * 1024;
// First four bytes of a ggml model, base64 — 6c 6d 67 67 ("lmgg").
const MAGIC = 'bG1nZw==';
const STATE = 'file:///docs/whisper/download-state.json';
let model: typeof import('../whisperModel');
let files: Map<string, { exists: boolean; size?: number; magic?: string }>;
let download: jest.Mock;
let write: jest.Mock;
let close: jest.Mock;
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
  // A positioned base64 read is the model-header probe; anything else is the legacy pause state.
  // Entries may carry `magic` to stand in for a non-model body (an HTML error page); the default
  // is the real ggml magic so an ordinary retained prefix still resumes.
  fs.readAsStringAsync.mockImplementation(async (path: string, opts?: { encoding?: string }) => {
    if (opts?.encoding === 'base64') return files.get(path)?.magic ?? MAGIC;
    return JSON.stringify({ url: URL, fileUri: PATH, resumeData: 'resume' });
  });
  download = jest.fn(async () => { files.set(SCRATCH, { exists: true, size: SIZE }); return { uri: SCRATCH, status: 200, headers: {} }; });
  fs.moveAsync.mockImplementation(async ({ from, to }) => { files.set(to, files.get(from)!); files.delete(from); });
  write = jest.fn((bytes: { length: number }) => { files.set(PATH, { exists: true, size: (files.get(PATH)?.size ?? 0) + bytes.length }); });
  close = jest.fn();
  mockFile.mockImplementation((path: string) => ({
    exists: files.has(path), create: () => files.set(path, { exists: true, size: 0 }),
    bytesSync: () => ({ length: files.get(path)?.size }),
    open: () => fileHandle58(write, close),
  }));
  fs.createDownloadResumable.mockImplementation(() => ({ downloadAsync: download }));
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

it('frees the native context on release and reports a failed teardown to Sentry without throwing', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  const nativeRelease = jest.fn().mockRejectedValue(new Error('native release failed'));
  mockInit.mockResolvedValueOnce({ transcribe, release: nativeRelease });
  await model.ensureContext();
  expect(() => model.releaseWhisperContext()).not.toThrow();
  expect(nativeRelease).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  await Promise.resolve();
  expect(Sentry.captureException).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({ tags: expect.objectContaining({ flow: 'releaseWhisperContext' }) }),
  );
});

it('tolerates a context with no native release (older whisper.rn / not yet initialized)', () => {
  expect(() => model.releaseWhisperContext()).not.toThrow();
});

it('waits for a pending native release before starting a new native init, so no two contexts are ever live', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  let resolveRelease!: () => void;
  const nativeRelease = jest.fn(() => new Promise<void>(resolve => { resolveRelease = resolve; }));
  mockInit.mockResolvedValueOnce({ transcribe, release: nativeRelease });
  await model.ensureContext();
  expect(mockInit).toHaveBeenCalledTimes(1);
  model.releaseWhisperContext();
  mockInit.mockResolvedValueOnce({ transcribe });
  let settled = false;
  const ensurePromise = model.ensureContext().then(ctx => { settled = true; return ctx; });
  // Flush microtasks without resolving the native release; ensureContext must
  // still be waiting on it, so a second initWhisper() has not fired yet.
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(settled).toBe(false);
  expect(mockInit).toHaveBeenCalledTimes(1);
  resolveRelease();
  await ensurePromise;
  expect(settled).toBe(true);
  expect(mockInit).toHaveBeenCalledTimes(2);
});

it('proceeds with a new init after RELEASE_WAIT_TIMEOUT_MS if the native release never resolves', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  const nativeRelease = jest.fn(() => new Promise<void>(() => {})); // never settles
  mockInit.mockResolvedValueOnce({ transcribe, release: nativeRelease });
  await model.ensureContext();
  model.releaseWhisperContext();
  mockInit.mockResolvedValueOnce({ transcribe });
  let settled = false;
  const ensurePromise = model.ensureContext().then(ctx => { settled = true; return ctx; });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(settled).toBe(false);
  await jest.advanceTimersByTimeAsync(10_000); // RELEASE_WAIT_TIMEOUT_MS
  await ensurePromise;
  expect(settled).toBe(true);
  expect(mockInit).toHaveBeenCalledTimes(2);
  expect(Sentry.captureException).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({ tags: expect.objectContaining({ operation: 'awaitReleaseInFlight' }) }),
  );
});

it('does not let a stale, still-pending release null out a NEWER release that is genuinely in flight', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  let resolveRelease1!: () => void;
  const nativeRelease1 = jest.fn(() => new Promise<void>(resolve => { resolveRelease1 = resolve; }));
  mockInit.mockResolvedValueOnce({ transcribe, release: nativeRelease1 });
  await model.ensureContext(); // ctx1
  model.releaseWhisperContext(); // releaseInFlight = P1 (ctx1's release, pending forever until resolved)

  let resolveRelease2!: () => void;
  const nativeRelease2 = jest.fn(() => new Promise<void>(resolve => { resolveRelease2 = resolve; }));
  mockInit.mockResolvedValueOnce({ transcribe, release: nativeRelease2 });
  // P1 never resolves in time — ensureContext() times out waiting on it and proceeds to ctx2.
  const secondEnsure = model.ensureContext();
  await jest.advanceTimersByTimeAsync(10_000); // RELEASE_WAIT_TIMEOUT_MS
  await secondEnsure; // ctx2
  expect(mockInit).toHaveBeenCalledTimes(2);

  model.releaseWhisperContext(); // releaseInFlight = P2 (ctx2's release, still genuinely pending)
  resolveRelease1(); // the stale P1 finally resolves — must NOT clear releaseInFlight (it now holds P2)
  // Let P1's .catch/.finally actually run (not just get scheduled) BEFORE
  // starting the next ensureContext() call, so it reads whatever releaseInFlight
  // was left as — the bug this guards is exposed only from a FRESH read after
  // the stale finally has already (wrongly) cleared it.
  for (let i = 0; i < 10; i++) await Promise.resolve();

  mockInit.mockResolvedValueOnce({ transcribe });
  let thirdSettled = false;
  const thirdEnsure = model.ensureContext().then(ctx => { thirdSettled = true; return ctx; });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  // If P1's finally had wrongly nulled releaseInFlight, this would already be
  // waiting on nothing and call initWhisper() a third time immediately —
  // while ctx2's real native teardown (P2) is still in flight.
  expect(thirdSettled).toBe(false);
  expect(mockInit).toHaveBeenCalledTimes(2);

  resolveRelease2(); // now P2 (the genuinely current release) resolves
  await thirdEnsure;
  expect(thirdSettled).toBe(true);
  expect(mockInit).toHaveBeenCalledTimes(3);
});

it('reports a native release() that throws synchronously instead of rejecting', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  const nativeRelease = jest.fn(() => { throw new Error('sync release failure'); });
  mockInit.mockResolvedValueOnce({ transcribe, release: nativeRelease });
  await model.ensureContext();
  expect(() => model.releaseWhisperContext()).not.toThrow();
  expect(Sentry.captureException).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({ tags: expect.objectContaining({ operation: 'syncThrow' }) }),
  );
});

it('normalizes a non-Error synchronous throw from a native release()', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  const nativeRelease = jest.fn(() => { throw 'sync release failure'; });
  mockInit.mockResolvedValueOnce({ transcribe, release: nativeRelease });
  await model.ensureContext();
  expect(() => model.releaseWhisperContext()).not.toThrow();
  expect(Sentry.captureException).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({ tags: expect.objectContaining({ operation: 'syncThrow' }) }),
  );
});

it('reports whether a context is being downloaded/initialized', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  expect(model.isContextInitializing()).toBe(false);
  let resolveInit!: (ctx: unknown) => void;
  mockInit.mockImplementationOnce(() => new Promise(resolve => { resolveInit = resolve; }));
  const ensurePromise = model.ensureContext();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(model.isContextInitializing()).toBe(true);
  resolveInit({ transcribe });
  await ensurePromise;
  expect(model.isContextInitializing()).toBe(false);
});

it('normalizes a non-Error native teardown rejection before reporting it', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  const nativeRelease = jest.fn().mockRejectedValue('native release failed');
  mockInit.mockResolvedValueOnce({ transcribe, release: nativeRelease });
  await model.ensureContext();
  model.releaseWhisperContext();
  await Promise.resolve();
  await Promise.resolve();
  expect(Sentry.captureException).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({ tags: expect.objectContaining({ flow: 'releaseWhisperContext' }) }),
  );
});

it('downloads, reports bounded progress, and only purges obsolete model files', async () => {
  fs.readDirectoryAsync.mockResolvedValue(['ggml-old.bin', WHISPER_MODEL_FILENAME, 'recording-1.wav']);
  const progress = jest.fn();
  fs.createDownloadResumable.mockImplementation((_url, _path, _options, report) => {
    report({ totalBytesWritten: 0, totalBytesExpectedToWrite: 0 });
    report({ totalBytesWritten: -1, totalBytesExpectedToWrite: 10 });
    report({ totalBytesWritten: SIZE / 2, totalBytesExpectedToWrite: SIZE });
    report({ totalBytesWritten: SIZE * 2, totalBytesExpectedToWrite: SIZE });
    return { downloadAsync: download };
  });
  await model.ensureContext(progress);
  expect(progress.mock.calls.map(([p]) => p)).toEqual([0, 0, 0, 0.5, 1, 1, 1]);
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
    fs.deleteAsync.mockImplementation(async (path: string) => { if (path.endsWith('ggml-old.bin')) throw new Error('io'); files.delete(path); });
  }
  if (failure === 'state-clear-failure') {
    files.set(PATH, { exists: true, size: SIZE });
    files.set(STATE, { exists: true });
    fs.deleteAsync.mockRejectedValue(new Error('io'));
  }
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
});

it('clears obsolete opaque resume metadata', async () => {
  resume(12);
  await model.ensureContext();
  // Narrowed to the pause-state read this test is actually about. The model-header probe also
  // uses readAsStringAsync, but positioned and base64 — asserting the function is never called
  // at all would now fail for a reason unrelated to obsolete resume metadata.
  expect(
    (fs.readAsStringAsync as jest.Mock).mock.calls.filter(
      ([, opts]) => (opts as { encoding?: string } | undefined)?.encoding !== 'base64',
    ),
  ).toEqual([]);
  expect(fs.deleteAsync).toHaveBeenCalledWith(STATE, { idempotent: true });
  expect(fs.createDownloadResumable.mock.calls[0][2].headers.Range).toBe('bytes=12-8388619');
});

it.each([404, 302, 199, 503, undefined])('rejects HTTP bodies instead of loading them: %s', async status => {
  download.mockResolvedValue({ uri: PATH, status });
  const result = await finish(model.ensureContext());
  expect(result).toHaveProperty('error');
  expect(mockInit).not.toHaveBeenCalled();
  expect(download).toHaveBeenCalledTimes(status === 503 || status === undefined ? 4 : 1);
  expect(fs.deleteAsync).toHaveBeenCalledWith(SCRATCH, { idempotent: true });
});

it.each(['missing', 'empty', 'oversized', 'partial'])('rejects incomplete 200 bodies: %s', async kind => {
  download.mockImplementationOnce(async () => {
    if (kind !== 'missing') files.set(SCRATCH, { exists: true, size: kind === 'empty' ? 0 : kind === 'oversized' ? SIZE + 1 : 10 });
    return { uri: SCRATCH, status: 200, headers: {} };
  });
  expect(await finish(model.ensureContext())).toHaveProperty('value');
  expect(download).toHaveBeenCalledTimes(2);
  expect(write).not.toHaveBeenCalled();
});

it.each(['network', 'no-result'])('recovers a failed transfer: %s', async kind => {
  if (kind === 'no-result') download.mockResolvedValueOnce(undefined);
  else download.mockRejectedValueOnce(new Error('Network request failed'));
  expect(await finish(model.ensureContext())).toHaveProperty('value');
  expect(download).toHaveBeenCalledTimes(2);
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
  mockNetwork.mockResolvedValueOnce({ type: 'WIFI' }).mockResolvedValueOnce({ type: 'WIFI' }).mockResolvedValue({ type: 'CELLULAR' });
  download.mockRejectedValue(new Error('Network request failed'));
  const result = await finish(model.ensureContext());
  expect(result).toHaveProperty('error.message', expect.stringContaining('Connect to Wi-Fi'));
  expect(download).toHaveBeenCalledTimes(1);
});

it('continues an orphan prefix after a process kill without opaque resume state', async () => {
  files.set(PATH, { exists: true, size: 8 * 1024 * 1024 });
  const progress = jest.fn();
  await model.ensureContext(progress);
  expect(progress).toHaveBeenNthCalledWith(1, CHUNK / SIZE);
  expect(fs.createDownloadResumable.mock.calls[0][2]).toEqual({
    headers: { Range: 'bytes=8388608-16777215' },
  });
});

function serveRanges() {
  fs.createDownloadResumable.mockImplementation((_url, _path, options, report) => ({
    downloadAsync: jest.fn(async () => {
      const [start, end] = options.headers.Range.slice(6).split('-').map(Number);
      const size = end - start + 1;
      report({ totalBytesWritten: size, totalBytesExpectedToWrite: size });
      files.set(SCRATCH, { exists: true, size });
      return { uri: SCRATCH, status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${SIZE}` } };
    }),
  }));
}

// expo-file-system 58 made FileHandle.writeBytes async (goodparts-7bq): a range appended without
// the sync call is still in flight when the handle closes, so the model file stays short of the
// bytes the checkpoint claims. The handle mock accepts bytes only while open.
it('appends each range before the handle closes', async () => {
  serveRanges();
  await model.ensureContext();
  expect(write).toHaveBeenCalledTimes(Math.ceil(SIZE / CHUNK));
  expect(files.get(PATH)?.size).toBe(SIZE);
});

it('checkpoints every range and never loads the model before the final range', async () => {
  serveRanges();
  const progress = jest.fn();
  await model.ensureContext(progress);
  expect(fs.createDownloadResumable).toHaveBeenCalledTimes(Math.ceil(SIZE / CHUNK));
  expect(fs.createDownloadResumable.mock.calls[1][2].headers.Range).toBe(`bytes=${CHUNK}-${2 * CHUNK - 1}`);
  expect(write.mock.calls.map(([bytes]) => bytes.length)).toEqual([
    ...Array(Math.floor(SIZE / CHUNK)).fill(CHUNK), SIZE % CHUNK,
  ]);
  expect(close).toHaveBeenCalledTimes(write.mock.calls.length);
  expect(files.get(PATH)?.size).toBe(SIZE);
  expect(mockInit).toHaveBeenCalledTimes(1);
  expect(progress).toHaveBeenLastCalledWith(1);
  expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
});

it('recovers retained bytes on a new launch after an interrupted append', async () => {
  serveRanges();
  write.mockImplementationOnce(() => {
    files.set(PATH, { exists: true, size: 100 });
    throw new Error('ENOSPC');
  });
  await expect(model.ensureContext()).rejects.toThrow(MODEL_STORAGE_MESSAGE);
  expect(close).toHaveBeenCalledTimes(1);
  expect(mockInit).not.toHaveBeenCalled();
  expect(files.get(PATH)?.size).toBe(100);
  jest.isolateModules(() => { model = require('../whisperModel'); });
  await model.ensureContext();
  expect(fs.createDownloadResumable.mock.calls[1][2].headers.Range).toBe(`bytes=100-${100 + CHUNK - 1}`);
});

it('retains a prefix through exhausted network failures and uses it on the next launch', async () => {
  files.set(PATH, { exists: true, size: CHUNK });
  download.mockRejectedValue(new Error('Network request failed'));
  expect(await finish(model.ensureContext())).toHaveProperty('error');
  expect(download).toHaveBeenCalledTimes(4);
  expect(files.get(PATH)?.size).toBe(CHUNK);
  expect(mockInit).not.toHaveBeenCalled();
  jest.isolateModules(() => { model = require('../whisperModel'); });
  serveRanges();
  await model.ensureContext();
  expect(fs.createDownloadResumable.mock.calls[4][2].headers.Range).toBe(`bytes=${CHUNK}-${2 * CHUNK - 1}`);
});

// The free-space gate reserves only the REMAINING bytes when a prefix is retained, but a
// Range-ignoring origin answers 200 with a complete body that lands in scratch while the prefix
// is still on disk — so peak demand is prefix + full model, not prefix + remainder. The gate can
// therefore admit a download that cannot fit, and it is not fixable in advance: whether the
// origin honours Range is only knowable from the response status, by which point the body is
// already being written.
//
// What that costs is nothing the user can see beyond a wait. The shortfall surfaces as ENOSPC,
// isRetryableDownloadError lets isStorageError win outright, so the attempt is TERMINAL: no
// retry budget is spent re-failing, the copy blames storage instead of Wi-Fi, and every retained
// byte survives for the next launch. Pinned here because the three obvious "fixes" are all
// regressions — gating on the worst case blocks resumes that would have fitted, and recovering
// by discarding the prefix destroys up to ~148 MB of progress without asking.
it('keeps the retained prefix when a Range-ignoring 200 runs the disk out mid-body', async () => {
  const prefix = SIZE - CHUNK;
  files.set(PATH, { exists: true, size: prefix });
  // Exactly enough for the remainder, which is what the gate asks for — and far short of the
  // full body the 200 fallback actually writes.
  fs.getFreeDiskStorageAsync.mockResolvedValue(CHUNK + HEADROOM);
  download.mockRejectedValue(new Error('ENOSPC: no space left on device'));
  await expect(model.ensureContext()).rejects.toThrow(MODEL_STORAGE_MESSAGE);
  expect(download).toHaveBeenCalledTimes(1);
  expect(files.get(PATH)?.size).toBe(prefix);
  expect(mockInit).not.toHaveBeenCalled();
});

it.each(['wrong-start', 'wrong-end', 'wrong-total', 'missing-header', 'wrong-size', 'empty-200'])('never appends a mismatched response: %s', async kind => {
  files.set(PATH, { exists: true, size: 100 });
  download.mockImplementation(async () => {
    files.set(SCRATCH, { exists: true, size: kind === 'wrong-size' ? 5 : CHUNK });
    const range = `bytes ${kind === 'wrong-start' ? 0 : 100}-${kind === 'wrong-end' ? CHUNK : 100 + CHUNK - 1}/${kind === 'wrong-total' ? SIZE + 1 : SIZE}`;
    return { uri: SCRATCH, status: kind === 'empty-200' ? 200 : 206, headers: kind === 'missing-header' ? {} : { 'content-range': range } };
  });
  expect(await finish(model.ensureContext())).toHaveProperty('error');
  expect(write).not.toHaveBeenCalled();
  expect(files.get(PATH)?.size).toBe(100);
  expect(mockInit).not.toHaveBeenCalled();
});

it('restarts at zero after the server rejects a range', async () => {
  files.set(PATH, { exists: true, size: CHUNK });
  download.mockResolvedValueOnce({ uri: SCRATCH, status: 416 });
  expect(await finish(model.ensureContext())).toHaveProperty('value');
  expect(fs.createDownloadResumable.mock.calls[1][2].headers.Range).toBe(`bytes=0-${CHUNK - 1}`);
});

it.each([0, SIZE + 1])('discards an unusable cached size: %s', async size => {
  files.set(PATH, { exists: true, size });
  await model.ensureContext();
  expect(fs.deleteAsync).toHaveBeenCalledWith(PATH, { idempotent: true });
});

it('accounts for retained bytes at the disk gate', async () => {
  files.set(PATH, { exists: true, size: SIZE - 1 });
  fs.getFreeDiskStorageAsync.mockResolvedValue(50 * 1024 * 1024 + 1);
  serveRanges();
  await model.ensureContext();
  expect(write.mock.calls[0][0].length).toBe(1);
});

it.each([0, SIZE + 1])('does not accept a stalled or oversized append: %s', async size => {
  serveRanges();
  write.mockImplementation(() => files.set(PATH, { exists: true, size }));
  expect(await finish(model.ensureContext())).toHaveProperty('error');
  expect(mockInit).not.toHaveBeenCalled();
});

// A Range-ignoring origin answering a RESUME. The prefix on disk is the destination of the
// move, and the legacy moveAsync has no overwrite option: the real native call fails when the
// destination exists. The mock above overwrites happily, which is why this path looked fine —
// so this test models the native refusal explicitly. Before the fix the move threw, the finally
// deleted the validated full body, and the download could never complete against such an origin.
it('replaces a retained prefix when the origin ignores Range and returns a full body', async () => {
  files.set(PATH, { exists: true, size: CHUNK });
  fs.moveAsync.mockImplementation(async ({ from, to }: { from: string; to: string }) => {
    if (files.has(to)) throw new Error(`file exists: ${to}`);
    files.set(to, files.get(from)!);
    files.delete(from);
  });

  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
  expect(files.get(PATH)?.size).toBe(SIZE);
  // Replaced, never appended: an append onto the prefix would have produced CHUNK + SIZE.
  expect(write).not.toHaveBeenCalled();
});

// The old downloader wrote whatever the response body held, so a run that died before its
// status check could leave an HTML or JSON error page at the model path. It is non-empty and
// far under the expected size, which is indistinguishable from a good prefix by length alone —
// and resuming from its length appends real model bytes after it, reaching EXACTLY the expected
// size with a corrupt file that every later check accepts.
it('discards a retained prefix that is not a model and restarts from zero', async () => {
  files.set(PATH, { exists: true, size: 4096, magic: 'PGh0bWw=' }); // "<html"
  serveRanges();
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
  expect(fs.deleteAsync).toHaveBeenCalledWith(PATH, { idempotent: true });
  // Restarted from zero rather than resuming at 4096, which is the whole point.
  expect(fs.createDownloadResumable.mock.calls[0][2].headers.Range).toBe('bytes=0-8388607');
});

it('resumes a retained prefix that carries the model magic', async () => {
  files.set(PATH, { exists: true, size: 4096 });
  serveRanges();
  await model.ensureContext();
  expect(fs.deleteAsync).not.toHaveBeenCalledWith(PATH, { idempotent: true });
  expect(fs.createDownloadResumable.mock.calls[0][2].headers.Range).toBe('bytes=4096-8392703');
});

// An unreadable prefix is not a trustworthy one. Failing towards a fresh start costs a
// re-download; resuming onto it risks the corrupt-model path above.
it('treats an unreadable prefix as not a model', async () => {
  files.set(PATH, { exists: true, size: 4096 });
  fs.readAsStringAsync.mockRejectedValue(new Error('io'));
  serveRanges();
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
  expect(fs.deleteAsync).toHaveBeenCalledWith(PATH, { idempotent: true });
});

// A process killed between appending the last validated range and attemptModelDownload's
// finally leaves the model at its exact expected size with scratch beside it. Every later
// launch takes the cached fast path and returns immediately, so without a sweep here nothing
// ever revisits it and the leak is permanent.
it('sweeps a leaked scratch file when the cached model is already complete', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  files.set(SCRATCH, { exists: true, size: 1024 });
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
  expect(fs.deleteAsync).toHaveBeenCalledWith(SCRATCH, { idempotent: true });
  expect(files.has(SCRATCH)).toBe(false);
  // Still the fast path: no download was started to get there.
  expect(fs.createDownloadResumable).not.toHaveBeenCalled();
});

it('still prepares a complete cached model when that sweep fails', async () => {
  files.set(PATH, { exists: true, size: SIZE });
  files.set(SCRATCH, { exists: true, size: 1024 });
  fs.deleteAsync.mockRejectedValue(new Error('io'));
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
});

// headers is typed required, but it crosses the native bridge and the same function already
// uses result?.status. Object.entries(undefined) throws a TypeError, whose message matches no
// retryable pattern — so without the default it would dead-end the download rather than retry.
it('retries rather than dead-ends when a download result carries no headers', async () => {
  download.mockResolvedValue({ uri: SCRATCH, status: 206 });
  files.set(SCRATCH, { exists: true, size: CHUNK });
  const result = await finish(model.ensureContext());
  expect(result).toHaveProperty('error');
  // The per-attempt rejection is INCOMPLETE_MODEL, which IS retryable — so the loop spends its
  // whole budget and the message that surfaces is the exhausted-retries copy. Asserting the
  // attempt count is the actual proof of retryability; a TypeError would have stopped at one.
  expect(download).toHaveBeenCalledTimes(WHISPER_DOWNLOAD_MAX_ATTEMPTS);
  expect((result as { error: Error }).error.message).toMatch(/keeps failing/i);
});

it('ignores scratch cleanup failure after validated completion', async () => {
  // Initial abandoned scratch cleanup succeeds; final cleanup fails.
  fs.deleteAsync.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('cleanup'));
  await expect(model.ensureContext()).resolves.toHaveProperty('transcribe');
});

it('parks a retained range when Wi-Fi disappears between chunks', async () => {
  serveRanges();
  mockNetwork.mockResolvedValueOnce({ type: 'WIFI' }).mockResolvedValueOnce({ type: 'WIFI' }).mockResolvedValue({ type: 'CELLULAR' });
  await expect(model.ensureContext()).rejects.toThrow('Connect to Wi-Fi');
  expect(files.get(PATH)?.size).toBe(CHUNK);
  expect(fs.createDownloadResumable).toHaveBeenCalledTimes(1);
  expect(mockInit).not.toHaveBeenCalled();
});
