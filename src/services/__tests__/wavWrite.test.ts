import { WAV_WRITE_BATCH_BYTES, writeWavChunks, yieldWhileActive, type WavWriteAppState } from '../wavWrite';
import { fileHandle58 } from '../../../test-support/fileHandle58';

// The default yield reads the app state; only that is mocked.
const mockAppState = { currentState: 'active', addEventListener: jest.fn(() => ({ remove: jest.fn() })) };
jest.mock('react-native', () => ({
  get AppState() {
    return mockAppState;
  },
}));

// goodparts-bs5: the Stop path wrote the whole take in one synchronous loop, one JSI call per mic
// chunk, with no yield before the last byte. These pin the batched, yielding writer.
describe('writeWavChunks', () => {
  const chunk = (n: number, fill: number) => new Uint8Array(n).fill(fill);

  it('writes every byte, in order, in batches of at most the batch size', async () => {
    const writes: Uint8Array[] = [];
    const handle = fileHandle58((b) => writes.push(b));
    const parts = [chunk(3, 1), chunk(3, 2), chunk(3, 3), chunk(1, 4)];
    await writeWavChunks(handle, parts, { batchBytes: 6, yieldToEventLoop: async () => {} });
    expect(writes.map((w) => w.length)).toEqual([6, 4]);
    expect(writes.flatMap((w) => Array.from(w))).toEqual(parts.flatMap((p) => Array.from(p)));
  });

  it('yields between batches and never before the first or after the last', async () => {
    const order: string[] = [];
    const handle = fileHandle58((b) => order.push(`write ${b.length}`));
    await writeWavChunks(handle, [chunk(4, 1), chunk(4, 2), chunk(4, 3)], {
      batchBytes: 4,
      yieldToEventLoop: async () => {
        order.push('yield');
      },
    });
    expect(order).toEqual(['write 4', 'yield', 'write 4', 'yield', 'write 4']);
  });

  it('does not yield at all for a take that fits in one batch', async () => {
    const yieldToEventLoop = jest.fn(async () => {});
    await writeWavChunks(fileHandle58(() => {}), [chunk(10, 1), chunk(10, 2)], { batchBytes: 64, yieldToEventLoop });
    expect(yieldToEventLoop).not.toHaveBeenCalled();
  });

  it('stops at the first failed write and rejects with its error', async () => {
    const error = new Error('disk full');
    let calls = 0;
    const handle = fileHandle58(() => {
      calls += 1;
      if (calls === 2) throw error;
    });
    await expect(
      writeWavChunks(handle, [chunk(4, 1), chunk(4, 2), chunk(4, 3)], { batchBytes: 4, yieldToEventLoop: async () => {} }),
    ).rejects.toBe(error);
    expect(calls).toBe(2);
  });

  it('by default yields with a macrotask in the foreground, so frames and input run between batches', async () => {
    jest.useFakeTimers();
    mockAppState.currentState = 'active';
    try {
      const writes: number[] = [];
      const done = writeWavChunks(fileHandle58((b) => writes.push(b.length)), [chunk(2, 1), chunk(2, 2)], { batchBytes: 2 });
      await Promise.resolve();
      expect(writes).toEqual([2]);
      await jest.runAllTimersAsync();
      await done;
      expect(writes).toEqual([2, 2]);
    } finally {
      mockAppState.currentState = 'active';
      jest.useRealTimers();
    }
  });

  // goodparts-bs5 review: Android pauses JS timers in the background, so a background auto-stop
  // used to wait at the first yield with the job unpersisted and the take only in memory.
  it('writes a multi-batch take to the end in the background with no timer running', async () => {
    jest.useFakeTimers();
    mockAppState.currentState = 'background';
    try {
      const writes: number[] = [];
      await writeWavChunks(fileHandle58((b) => writes.push(b.length)), [chunk(2, 1), chunk(2, 2), chunk(2, 3)], { batchBytes: 2 });
      expect(writes).toEqual([2, 2, 2]);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      mockAppState.currentState = 'active';
      jest.useRealTimers();
    }
  });

  it('batches about a megabyte at a time by default', () => {
    expect(WAV_WRITE_BATCH_BYTES).toBe(1024 * 1024);
  });
});

describe('yieldWhileActive', () => {
  function fakeAppState(currentState: string | null) {
    let listener: ((next: string) => void) | null = null;
    const remove = jest.fn(() => {
      listener = null;
    });
    const appState: WavWriteAppState = {
      currentState,
      addEventListener: (_type, l) => {
        listener = l;
        return { remove };
      },
    };
    return { appState, remove, emit: (next: string) => listener?.(next) };
  }

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('waits for a macrotask in the foreground, then stops listening', async () => {
    const { appState, remove } = fakeAppState('active');
    let settled = false;
    const pending = yieldWhileActive(appState).then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await jest.runAllTimersAsync();
    await pending;
    expect(settled).toBe(true);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('does not wait at all when the app is not known to be in the foreground', async () => {
    for (const state of ['background', 'inactive', null]) {
      await yieldWhileActive(fakeAppState(state).appState);
    }
    expect(jest.getTimerCount()).toBe(0);
  });

  it('releases a waiting yield as soon as the app leaves, with its timer cleared', async () => {
    const { appState, remove, emit } = fakeAppState('active');
    const pending = yieldWhileActive(appState);
    emit('active');
    expect(jest.getTimerCount()).toBe(1);
    emit('background');
    await pending;
    expect(jest.getTimerCount()).toBe(0);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

