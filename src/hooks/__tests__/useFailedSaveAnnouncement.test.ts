import { AccessibilityInfo, AppState, Platform, type AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useFailedSaveAnnouncement } from '../useFailedSaveAnnouncement';

type Props = { failedSaves: number; error: string | null; takeInFlight: boolean; reflectModalOpen: boolean };
const IDLE: Props = { failedSaves: 0, error: null, takeInFlight: false, reflectModalOpen: false };
const SAVE_FAILED = 'Could not save your recording. Try again.';

// The RN mock's currentState is a jest.fn, never 'active', so a test that left it alone would see
// the hook wait for the foreground in silence. jest.replaceProperty refuses a jest.fn, hence the
// descriptor, which afterEach puts back.
const originalCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
let appNow: AppStateStatus;
let listeners: ((state: AppStateStatus) => void)[];
const mockRemove = jest.fn();
let addListener: jest.SpyInstance;
let announce: jest.SpyInstance;

beforeEach(() => {
  // The RN mock's addEventListener and announceForAccessibility are jest.fns already, so spyOn
  // hands back the same mock, and restoreAllMocks leaves their calls from the last test in place.
  jest.clearAllMocks();
  appNow = 'active';
  listeners = [];
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => appNow });
  addListener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.push(listener);
    return {
      remove: () => {
        mockRemove();
        listeners = listeners.filter((l) => l !== listener);
      },
    } as never;
  });
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  Object.defineProperty(AppState, 'currentState', originalCurrentState);
  jest.restoreAllMocks();
});

async function mount(initial: Partial<Props> = {}) {
  let props = { ...IDLE, ...initial };
  const hook = await renderHook((p: Props) => useFailedSaveAnnouncement(p.failedSaves, p), { initialProps: props });
  return {
    /** The provider re-rendering with a changed count or flow. */
    update: (next: Partial<Props>) => {
      props = { ...props, ...next };
      return hook.rerender(props);
    },
    unmount: hook.unmount,
  };
}

/** AppState moving to `state`: RN sets currentState before it calls the listeners. */
const appMoves = (state: AppStateStatus) =>
  act(async () => {
    appNow = state;
    listeners.forEach((listener) => listener(state));
  });

/** A let-go really let go: nothing spoken, and not quietly waiting for the foreground either. */
function expectSaidNothing() {
  expect(announce).not.toHaveBeenCalled();
  expect(addListener).not.toHaveBeenCalled();
}

describe('useFailedSaveAnnouncement', () => {
  // A mount after App Lock, say, was not changed by anything the user just did.
  it('says nothing on mount, whatever count and error it mounts with', async () => {
    await mount({ failedSaves: 3, error: SAVE_FAILED });
    expectSaidNothing();
  });

  it('speaks a failed save once, and not again when the flow changes after', async () => {
    const { update } = await mount();
    await update({ failedSaves: 1, error: SAVE_FAILED });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith(SAVE_FAILED);

    await update({ error: 'Could not start recording', takeInFlight: true });
    await update({ takeInFlight: false });
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('speaks a second failure with the same words', async () => {
    const { update } = await mount();
    await update({ failedSaves: 1, error: SAVE_FAILED });
    await update({ failedSaves: 2 });
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith(SAVE_FAILED);
  });

  // The tap that started the newer take hears whatever the flow shows (useBlockedStartAnnouncement).
  it('lets go of a failure that lands while a take is in flight, and does not speak it when the take ends', async () => {
    const { update } = await mount({ takeInFlight: true });
    await update({ failedSaves: 1, error: SAVE_FAILED });
    await update({ takeInFlight: false });
    expectSaidNothing();
  });

  it('waits while the app is away, and speaks once it is back', async () => {
    appNow = 'background';
    const { update } = await mount();
    await update({ failedSaves: 1, error: SAVE_FAILED });
    expect(announce).not.toHaveBeenCalled();
    expect(listeners).toHaveLength(1);

    await appMoves('inactive');
    expect(announce).not.toHaveBeenCalled();

    await appMoves('active');
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith(SAVE_FAILED);
    expect(mockRemove).toHaveBeenCalled();
    expect(listeners).toHaveLength(0);
  });

  it('drops a waiting failure whose error a new attempt cleared before the app came back', async () => {
    appNow = 'background';
    const { update } = await mount();
    await update({ failedSaves: 1, error: SAVE_FAILED });
    await update({ error: null });
    expect(listeners).toHaveLength(0);

    await appMoves('active');
    expect(announce).not.toHaveBeenCalled();
  });

  it('stops listening if it unmounts while waiting', async () => {
    appNow = 'background';
    const { update, unmount } = await mount();
    await update({ failedSaves: 1, error: SAVE_FAILED });
    await unmount();
    expect(mockRemove).toHaveBeenCalledTimes(1);
    expect(announce).not.toHaveBeenCalled();
  });

  // RecordModal shows the error in InlineError, a live region on Android, which reads it already.
  it.each([
    ['android', 0],
    ['ios', 1],
  ] as const)('with the reflect modal open, leaves the error to its live region on Android only (%s)', async (os, spoken) => {
    jest.replaceProperty(Platform, 'OS', os);
    const { update } = await mount({ reflectModalOpen: true });
    await update({ failedSaves: 1, error: SAVE_FAILED });
    expect(announce).toHaveBeenCalledTimes(spoken);
    expect(addListener).not.toHaveBeenCalled();
  });
});
