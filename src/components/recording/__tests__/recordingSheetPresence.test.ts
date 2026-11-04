import { act, renderHook } from '@testing-library/react-native';
import {
  INITIAL_RECORDING_SHEET_PRESENCE,
  RECORDING_SHEET_CLOSE_FALLBACK_MS,
  recordingSheetPresenceReducer as reduce,
  useRecordingSheetPresence,
  type RecordingSheetPresenceState,
} from '../recordingSheetPresence';

const open: RecordingSheetPresenceState = { presence: 'open', generation: 1 };
const closing: RecordingSheetPresenceState = { presence: 'closing', generation: 1 };
const hidden: RecordingSheetPresenceState = { presence: 'hidden', generation: 1 };
const show = (shown: boolean, reduceMotion: boolean | null = false) =>
  ({ type: 'visibility', shown, reduceMotion }) as const;

// goodparts-jss (MOT-02): on Stop the sheet slides away instead of vanishing in one frame.
describe('recordingSheetPresenceReducer', () => {
  it('opens a fresh sheet for each take', () => {
    expect(reduce(INITIAL_RECORDING_SHEET_PRESENCE, show(true))).toEqual({ presence: 'open', generation: 1 });
    expect(reduce(hidden, show(true))).toEqual({ presence: 'open', generation: 2 });
    expect(reduce(open, show(true))).toBe(open);
  });

  it('gives a take started while the old sheet slides away a new sheet', () => {
    expect(reduce(closing, show(true))).toEqual({ presence: 'open', generation: 2 });
  });

  it('slides the sheet away on Stop when motion is allowed', () => {
    expect(reduce(open, show(false))).toEqual(closing);
    expect(reduce(closing, show(false))).toBe(closing);
  });

  it.each([true, null])('takes the sheet down at once when Reduce Motion reads %s', (setting) => {
    expect(reduce(open, show(false, setting))).toEqual(hidden);
  });

  // goodparts-gdq: Reduce Motion turned on mid-slide kept the sheet up until the fallback.
  it.each([true, null])('takes a sliding sheet down at once when Reduce Motion reads %s', (setting) => {
    expect(reduce(closing, show(false, setting))).toEqual(hidden);
  });

  it('stays hidden with no take', () => {
    expect(reduce(hidden, show(false))).toBe(hidden);
  });

  it('hides a closing sheet once its slide ends, and ignores a late report', () => {
    expect(reduce(closing, { type: 'closed' })).toEqual(hidden);
    expect(reduce(open, { type: 'closed' })).toBe(open);
    expect(reduce(hidden, { type: 'closed' })).toBe(hidden);
  });
});

describe('useRecordingSheetPresence', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const mount = (shown: boolean) =>
    renderHook((props: { shown: boolean; reduceMotion: boolean | null }) => useRecordingSheetPresence(props.shown, props.reduceMotion), {
      initialProps: { shown, reduceMotion: false as boolean | null },
    });

  it('keeps the sheet through its slide and hides it when the sheet reports the end', async () => {
    const { result, rerender } = await mount(true);
    expect(result.current.presence).toBe('open');
    await rerender({ shown: false, reduceMotion: false });
    expect(result.current.presence).toBe('closing');
    await act(async () => { result.current.onClosed(); });
    expect(result.current.presence).toBe('hidden');
  });

  it('takes a closing sheet down anyway when its report never comes', async () => {
    const { result, rerender } = await mount(true);
    await rerender({ shown: false, reduceMotion: false });
    await act(async () => { jest.advanceTimersByTime(RECORDING_SHEET_CLOSE_FALLBACK_MS); });
    expect(result.current.presence).toBe('hidden');
  });

  it('drops the fallback when a new take reopens the sheet first', async () => {
    const { result, rerender } = await mount(true);
    await rerender({ shown: false, reduceMotion: false });
    await rerender({ shown: true, reduceMotion: false });
    await act(async () => { jest.advanceTimersByTime(RECORDING_SHEET_CLOSE_FALLBACK_MS); });
    expect(result.current).toEqual(expect.objectContaining({ presence: 'open', generation: 2 }));
  });
});
