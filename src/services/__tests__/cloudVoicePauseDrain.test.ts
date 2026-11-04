/**
 * The cloud_voice kill switch in the transcription drain (GOO-1019): pause and hold. A cloud take
 * is held, audio kept, while the switch is off, and never failed, never moved to the on-device
 * engine. The `transcribe` function's cloud_voice_paused answer is held the same way and recorded
 * as the switch being off. The drain runs again when the switch comes back on.
 *
 * Only the native and network edges are mocked: the queue, the gates and the switches run for real.
 */
import type { TranscriptionJob } from '../transcriptionQueue';
import type { TranscriptionCallbacks } from '../recording';

const mockInfo = jest.fn();
const mockDeleteWav = jest.fn();
const mockConsent = jest.fn();
const mockNetwork = jest.fn();
const mockListen = jest.fn();
const mockCapture = jest.fn();
const mockFetchSwitches = jest.fn();
const mockTestLab = jest.fn(() => false);
jest.mock('../testLab', () => ({ runsOnTestLab: () => mockTestLab() }));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  getInfoAsync: (...a: unknown[]) => mockInfo(...a),
  deleteAsync: (...a: unknown[]) => mockDeleteWav(...a),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: jest.fn().mockResolvedValue(null), setItem: jest.fn().mockResolvedValue(undefined) },
  setItem: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@sentry/react-native', () => ({ captureException: (...a: unknown[]) => mockCapture(...a), addBreadcrumb: jest.fn() }));
jest.mock('../../supabase/journal', () => ({ createEntryAudioUploadUrl: jest.fn(), deleteEntryAudio: jest.fn() }));
jest.mock('../transcriptionPreference', () => ({ hasCloudConsentForTake: (...a: unknown[]) => mockConsent(...a) }));
jest.mock('../transcription/cloudAssemblyAI', () => ({ TranscribeOwnershipMismatchError: class extends Error {} }));
jest.mock('../../supabase/killSwitches', () => ({ fetchKillSwitches: (...a: unknown[]) => mockFetchSwitches(...a) }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: (...a: unknown[]) => mockNetwork(...a),
  addNetworkStateListener: (...a: unknown[]) => mockListen(...a),
}));

let drain: typeof import('../transcriptionDrain');
let switches: typeof import('../killSwitches');
let runtime: typeof import('../transcriptionQueueRuntime')['queueRuntime'];
let CloudVoicePausedError: typeof import('../transcription/cloudAssemblyAIParse')['CloudVoicePausedError'];
let uid: string | null;
let callbacks: jest.Mocked<TranscriptionCallbacks>;
let engine: { id: 'cloudAssemblyAI' | 'whisperOnDevice'; prepare: jest.Mock; transcribe: jest.Mock; isReady: jest.Mock; release: jest.Mock };
const job: TranscriptionJob = { jobId: '1', uid: 'u1', createdAt: 100, durationSec: 10, promptId: null, wavUri: 'take.wav' };

function queue(): void {
  runtime.queueState = { activeId: null, queue: [job] };
  runtime.persistedJobs = [job];
}

async function settle(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

async function run(): Promise<void> {
  drain.setActiveTranscriberResolver(() => engine);
  await drain.drainTranscriptions();
}

function expectHeld(): void {
  expect(callbacks.onPaused).toHaveBeenCalledWith('1');
  expect(callbacks.onFailed).not.toHaveBeenCalled();
  expect(callbacks.onOffline).not.toHaveBeenCalled();
  expect(runtime.queueState.queue).toEqual([job]); // deferred at the head, not failed or parked
  expect(runtime.persistedJobs).toEqual([job]);
  expect(mockDeleteWav).not.toHaveBeenCalled(); // the audio is kept
  expect(mockCapture).not.toHaveBeenCalled();
}

// Fake timers throughout: a paused answer arms the recheck timer, which must not outlive a test.
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.resetModules();
  runtime = require('../transcriptionQueueRuntime').queueRuntime;
  drain = require('../transcriptionDrain');
  switches = require('../killSwitches');
  CloudVoicePausedError = require('../transcription/cloudAssemblyAIParse').CloudVoicePausedError;
  uid = 'u1';
  callbacks = {
    currentUid: jest.fn(() => uid), onPending: jest.fn(), onFailed: jest.fn(), onOffline: jest.fn(), onPaused: jest.fn(),
    onTranscribed: jest.fn().mockResolvedValue(undefined), onAudioUploaded: jest.fn().mockResolvedValue(undefined),
    onAlreadySubmitted: jest.fn().mockResolvedValue(undefined),
  };
  runtime.transcriptionCallbacks = callbacks;
  engine = { id: 'cloudAssemblyAI', prepare: jest.fn().mockResolvedValue(undefined), transcribe: jest.fn().mockResolvedValue('I feel sad today, again'), isReady: jest.fn(), release: jest.fn() };
  mockInfo.mockResolvedValue({ exists: true, size: 100 });
  mockDeleteWav.mockResolvedValue(undefined);
  mockConsent.mockResolvedValue(true);
  mockNetwork.mockResolvedValue({ isConnected: true });
  mockListen.mockReturnValue({ remove: jest.fn() });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

// goodparts-p71g: Play's pre-launch robots on Firebase Test Lab never send a take to the cloud.
describe('on a Test Lab device', () => {
  beforeEach(() => {
    mockTestLab.mockReturnValue(true);
    switches.applyKillSwitchRead({ kind: 'read', rows: { cloud_voice: true } });
  });
  afterEach(() => mockTestLab.mockReturnValue(false));

  it('holds a cloud take with cloud voice on, and never sends it', async () => {
    queue();

    await run();
    await run(); // every later drain holds it again

    expect(engine.prepare).not.toHaveBeenCalled();
    expect(engine.transcribe).not.toHaveBeenCalled();
    expectHeld();
  });

  it('keeps holding it when the switch turns on again', async () => {
    switches.applyKillSwitchRead({ kind: 'read', rows: { cloud_voice: false } });
    queue();
    await run();

    switches.applyKillSwitchRead({ kind: 'read', rows: { cloud_voice: true } });
    await settle();

    expect(engine.transcribe).not.toHaveBeenCalled();
    expectHeld();
  });

  it('leaves an on-device take alone', async () => {
    engine.id = 'whisperOnDevice';
    queue();

    await run();

    expect(engine.transcribe).toHaveBeenCalledTimes(1);
    expect(callbacks.onPaused).not.toHaveBeenCalled();
  });
});

describe('while cloud voice is off', () => {
  it('holds a cloud take before anything is read, the fail-safe default', async () => {
    queue();

    await run();

    expect(engine.prepare).not.toHaveBeenCalled();
    expect(engine.transcribe).not.toHaveBeenCalled();
    expectHeld();
  });

  it('holds a cloud take the server switched off, and never fails it', async () => {
    switches.applyKillSwitchRead({ kind: 'read', rows: { cloud_voice: false } });
    queue();

    await run();
    await run(); // a later drain (a new take, a relaunch) holds it again

    expect(engine.transcribe).not.toHaveBeenCalled();
    expectHeld();
  });

  it('shows it as paused, not offline, when the device is offline too', async () => {
    mockNetwork.mockResolvedValue({ isConnected: false });
    queue();

    await run();

    expectHeld();
  });

  it('asks the switches the device stored before holding a take at launch', async () => {
    const storage = jest.requireMock('@react-native-async-storage/async-storage').default as { getItem: jest.Mock };
    storage.getItem.mockResolvedValueOnce(JSON.stringify({ paywall: true, recording: true, cloud_voice: true }));
    queue();

    await run();

    expect(engine.transcribe).toHaveBeenCalledTimes(1);
    expect(callbacks.onPaused).not.toHaveBeenCalled();
  });

  it('never holds an on-device take', async () => {
    engine.id = 'whisperOnDevice';
    queue();

    await run();

    expect(engine.transcribe).toHaveBeenCalledTimes(1);
    expect(callbacks.onPaused).not.toHaveBeenCalled();
  });
});

describe('when cloud voice comes back on', () => {
  it('drains the held take at once', async () => {
    queue();
    await run();
    await run(); // two holds arm one wake
    expect(engine.transcribe).not.toHaveBeenCalled();

    switches.applyKillSwitchRead({ kind: 'read', rows: {} });
    await settle();

    expect(engine.transcribe).toHaveBeenCalledTimes(1);
    expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
    expect(runtime.queueState.queue).toEqual([]);
  });

  it('does not drain for a change that leaves cloud voice off', async () => {
    queue();
    await run();

    switches.applyKillSwitchRead({ kind: 'read', rows: { cloud_voice: false, recording: false } });
    await settle();

    expect(engine.transcribe).not.toHaveBeenCalled();
  });

  it('drains once, then stops listening', async () => {
    queue();
    await run();
    switches.applyKillSwitchRead({ kind: 'read', rows: {} });
    await settle();
    engine.transcribe.mockClear();

    switches.applyKillSwitchRead({ kind: 'read', rows: { recording: false } });
    await settle();

    expect(engine.transcribe).not.toHaveBeenCalled();
  });
});

describe('the transcribe function answering cloud_voice_paused', () => {
  beforeEach(() => {
    switches.applyKillSwitchRead({ kind: 'read', rows: {} });
  });

  it('holds the take, records cloud voice as off, and reports nothing', async () => {
    engine.transcribe.mockRejectedValueOnce(new CloudVoicePausedError());
    queue();

    await run();

    expect(engine.transcribe).toHaveBeenCalledTimes(1);
    expectHeld();
    expect(switches.isFeatureOn('cloud_voice')).toBe(false);
  });

  it('sends the take once the switch is read as on again', async () => {
    engine.transcribe.mockRejectedValueOnce(new CloudVoicePausedError());
    queue();
    await run();

    switches.applyKillSwitchRead({ kind: 'read', rows: {} });
    await settle();

    expect(engine.transcribe).toHaveBeenCalledTimes(2);
    expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
  });

  it('leaves the take to its own account when the session moved during the request', async () => {
    engine.transcribe.mockImplementationOnce(async () => {
      uid = null;
      throw new CloudVoicePausedError();
    });
    queue();

    await run();

    expect(callbacks.onPaused).not.toHaveBeenCalled();
    expect(callbacks.onFailed).not.toHaveBeenCalled();
    expect(runtime.queueState.queue).toEqual([job]);
  });
});

describe('rechecking the switch after a cloud_voice_paused answer', () => {
  // The function also answers cloud_voice_paused when its own read of the switch fails. A
  // foregrounded, online app gets no foreground or reconnect read, so without a recheck a
  // transient database failure would hold every take until the next launch.
  let pause: typeof import('../transcriptionDrain/cloudVoicePause');
  const [first, second, third] = [30_000, 120_000, 600_000];

  beforeEach(() => {
    pause = require('../transcriptionDrain/cloudVoicePause');
    switches.applyKillSwitchRead({ kind: 'read', rows: {} });
    engine.transcribe.mockRejectedValueOnce(new CloudVoicePausedError());
    queue();
  });

  async function elapse(ms: number): Promise<void> {
    await jest.advanceTimersByTimeAsync(ms);
    await settle();
  }

  it('waits on a bounded backoff', () => {
    expect(pause.SERVER_PAUSE_RECHECK_DELAYS_MS).toEqual([first, second, third]);
  });

  it('reads the switch from the server, as the signed-in account, and sends the take when it is on', async () => {
    mockFetchSwitches.mockResolvedValue({ kind: 'read', rows: {} });
    await run();
    expect(mockFetchSwitches).not.toHaveBeenCalled();

    await elapse(first);

    expect(mockFetchSwitches).toHaveBeenCalledWith('u1');
    expect(engine.transcribe).toHaveBeenCalledTimes(2);
    expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
  });

  it('stops rechecking when the server reads the switch as off: the pause is real', async () => {
    mockFetchSwitches.mockResolvedValue({ kind: 'read', rows: { cloud_voice: false } });
    await run();

    await elapse(first + second + third);

    expect(mockFetchSwitches).toHaveBeenCalledTimes(1);
    expect(engine.transcribe).toHaveBeenCalledTimes(1);
    expectHeld();
  });

  it('reads again, later each time, while the read fails, then stops', async () => {
    mockFetchSwitches.mockResolvedValue({ kind: 'failed' });
    await run();

    await elapse(first);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(1);
    await elapse(second - 1);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(1);
    await elapse(1);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(2);
    await elapse(third);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(3);
    await elapse(third * 10);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(3);

    expect(switches.isFeatureOn('cloud_voice')).toBe(false); // a failed read changes nothing
    expectHeld();
  });

  it('spends the same budget when each recheck reads on and the function pauses again', async () => {
    mockFetchSwitches.mockResolvedValue({ kind: 'read', rows: {} });
    engine.transcribe.mockRejectedValue(new CloudVoicePausedError());
    await run();

    await elapse(first + second + third + third * 10);

    expect(mockFetchSwitches).toHaveBeenCalledTimes(3);
    expect(engine.transcribe).toHaveBeenCalledTimes(4);
    expectHeld();
  });

  it('asks nothing with no one signed in when it fires: the read at sign-in answers', async () => {
    await run();
    uid = null;
    await elapse(first);
    runtime.transcriptionCallbacks = null;
    pause.holdForServerCloudVoicePause(job);
    await elapse(second);

    expect(mockFetchSwitches).not.toHaveBeenCalled();
  });

  it('arms one recheck however many takes the function pauses', async () => {
    mockFetchSwitches.mockResolvedValue({ kind: 'read', rows: { cloud_voice: false } });
    await run();
    pause.holdForServerCloudVoicePause(job);

    await elapse(first);

    expect(mockFetchSwitches).toHaveBeenCalledTimes(1);
  });

  it('gives a fresh budget to a later pause, once the server confirmed one', async () => {
    mockFetchSwitches.mockResolvedValueOnce({ kind: 'read', rows: { cloud_voice: false } });
    await run();
    await elapse(first);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(1);

    mockFetchSwitches.mockResolvedValue({ kind: 'read', rows: {} });
    pause.holdForServerCloudVoicePause(job);
    await elapse(first);

    expect(mockFetchSwitches).toHaveBeenCalledTimes(2);
  });

  it('gives a later glitch the full budget once a take went through after the first', async () => {
    // Glitch one: spends a recheck, reads on, and the take goes through. The episode is over.
    mockFetchSwitches.mockResolvedValue({ kind: 'read', rows: {} });
    await run();
    await elapse(first);
    expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);

    // Hours later, glitch two: the function pauses again and every read fails.
    mockFetchSwitches.mockClear();
    mockFetchSwitches.mockResolvedValue({ kind: 'failed' });
    engine.transcribe.mockRejectedValueOnce(new CloudVoicePausedError());
    queue();
    await run();

    await elapse(first);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(1);
    await elapse(second);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(2);
    await elapse(third);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(3);
  });

  it('drops a waiting recheck once a take goes through another way', async () => {
    mockFetchSwitches.mockResolvedValue({ kind: 'read', rows: {} });
    await run();

    switches.applyKillSwitchRead({ kind: 'read', rows: {} }); // a foreground read: on
    await settle();
    expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
    await elapse(first);

    expect(mockFetchSwitches).not.toHaveBeenCalled();
  });

  it('keeps the budget spent when the take that went through was on-device', async () => {
    mockFetchSwitches.mockResolvedValue({ kind: 'failed' });
    await run();
    await elapse(first + second + third);
    expect(mockFetchSwitches).toHaveBeenCalledTimes(3);

    // An on-device take says nothing about the transcribe function.
    engine.id = 'whisperOnDevice';
    queue();
    await run();
    expect(callbacks.onTranscribed).toHaveBeenCalledTimes(1);
    pause.holdForServerCloudVoicePause(job);
    await elapse(third * 10);

    expect(mockFetchSwitches).toHaveBeenCalledTimes(3);
  });

  it('drops a recheck answer that a newer read overtook', async () => {
    let answer: (read: unknown) => void = () => undefined;
    mockFetchSwitches.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    await run();
    await elapse(first);

    switches.beginKillSwitchRead()({ kind: 'read', rows: { cloud_voice: false } });
    answer({ kind: 'read', rows: {} });
    await settle();

    expect(switches.isFeatureOn('cloud_voice')).toBe(false);
    expect(engine.transcribe).toHaveBeenCalledTimes(1);
  });
});
