import React from 'react';
import { Text, AccessibilityInfo } from 'react-native';
import { render, act } from '@testing-library/react-native';

import { useReduceMotionLive } from '../useReduceMotionLive';

// GOO-443 guard: the live Reduce Motion hook. Reanimated's useReducedMotion
// returns a value captured at app start and never re-renders on change
// (ProcessingRing documented this before the hook was extracted); this hook
// subscribes to reduceMotionChanged and resolves the initial value async —
// `null` until known, so loops gated on `=== false` never flash motion at a
// Reduce Motion user during the first frames.

jest.mock('react-native', () => {
  const rn = jest.requireActual('react-native');
  return Object.setPrototypeOf(
    {
      AccessibilityInfo: {
        ...rn.AccessibilityInfo,
        isReduceMotionEnabled: jest.fn(),
        addEventListener: jest.fn(),
      },
    },
    rn,
  );
});

const mockedInfo = AccessibilityInfo as jest.Mocked<typeof AccessibilityInfo>;

function Probe({ out }: { out: { value: boolean | null } }) {
  out.value = useReduceMotionLive();
  return <Text>probe</Text>;
}

describe('useReduceMotionLive (GOO-443)', () => {
  let listeners: Array<(v: boolean) => void>;
  let removed: number;

  beforeEach(() => {
    listeners = [];
    removed = 0;
    mockedInfo.addEventListener.mockImplementation((_event, handler) => {
      listeners.push(handler as unknown as (v: boolean) => void);
      return { remove: () => { removed += 1; } } as never;
    });
  });

  it('is null until the async check resolves, then reflects it', async () => {
    let resolve!: (v: boolean) => void;
    mockedInfo.isReduceMotionEnabled.mockReturnValue(new Promise((r) => { resolve = r; }));
    const out = { value: false as boolean | null };
    await render(<Probe out={out} />);
    expect(out.value).toBeNull();
    await act(async () => { resolve(true); });
    expect(out.value).toBe(true);
  });

  // goodparts-gdq: a component mounted later (the pending-take peek, after Stop) read null on its
  // first frame, so it skipped its entrance even though the setting was long known.
  it('starts a later mount from the last known reading, not from null', async () => {
    mockedInfo.isReduceMotionEnabled.mockResolvedValue(false);
    const first = { value: null as boolean | null };
    // The first mount stays, as the app shell's consumers do while the peek mounts.
    await render(<Probe out={first} />);
    await act(async () => {});

    mockedInfo.isReduceMotionEnabled.mockReturnValue(new Promise(() => {}));
    const later = { value: null as boolean | null };
    await render(<><Probe out={first} /><Probe out={later} /></>);
    expect(later.value).toBe(false);
  });

  // Copilot on #1379: the app lock unmounts every consumer, so no change event can reach the
  // cache. If the setting changes while locked, a reading kept from before would be stale.
  it('starts from null again once every mount has left', async () => {
    mockedInfo.isReduceMotionEnabled.mockResolvedValue(false);
    const first = { value: null as boolean | null };
    const view = await render(<Probe out={first} />);
    await act(async () => {});
    expect(first.value).toBe(false);
    await view.unmount();
    await act(async () => {});

    mockedInfo.isReduceMotionEnabled.mockReturnValue(new Promise(() => {}));
    const later = { value: null as boolean | null };
    await render(<Probe out={later} />);
    expect(later.value).toBeNull();
  });

  // Copilot on #1379: a remount in the same commit (a swapped root, StrictMode's re-run) is not
  // every mount leaving, and must keep the reading.
  it('keeps the reading across an unmount and remount in one commit', async () => {
    mockedInfo.isReduceMotionEnabled.mockResolvedValue(false);
    const first = { value: null as boolean | null };
    const view = await render(<Probe key="a" out={first} />);
    await act(async () => {});

    mockedInfo.isReduceMotionEnabled.mockReturnValue(new Promise(() => {}));
    const swapped = { value: null as boolean | null };
    // A new key: React unmounts the old Probe and mounts a new one in the same commit.
    await view.rerender(<Probe key="b" out={swapped} />);
    await act(async () => {});
    const later = { value: null as boolean | null };
    await render(<Probe out={later} />);
    expect(later.value).toBe(false);
  });

  it('carries a live change to later mounts too', async () => {
    mockedInfo.isReduceMotionEnabled.mockResolvedValue(false);
    const first = { value: null as boolean | null };
    await render(<Probe out={first} />);
    await act(async () => {});
    await act(async () => { for (const l of listeners) l(true); });

    mockedInfo.isReduceMotionEnabled.mockReturnValue(new Promise(() => {}));
    const later = { value: null as boolean | null };
    await render(<Probe out={later} />);
    expect(later.value).toBe(true);
  });

  it('responds live to reduceMotionChanged', async () => {
    mockedInfo.isReduceMotionEnabled.mockResolvedValue(false);
    const out = { value: null as boolean | null };
    await render(<Probe out={out} />);
    await act(async () => {});
    expect(out.value).toBe(false);
    await act(async () => { listeners.forEach((l) => l(true)); });
    expect(out.value).toBe(true);
  });

  it('a slow initial resolve does not overwrite a newer change event', async () => {
    let resolve!: (v: boolean) => void;
    mockedInfo.isReduceMotionEnabled.mockReturnValue(new Promise((r) => { resolve = r; }));
    const out = { value: null as boolean | null };
    await render(<Probe out={out} />);
    // The user toggles Reduce Motion ON before the initial check resolves...
    await act(async () => { listeners.forEach((l) => l(true)); });
    expect(out.value).toBe(true);
    // ...then the stale initial "false" arrives. It must lose.
    await act(async () => { resolve(false); });
    expect(out.value).toBe(true);
  });

  it('unsubscribes on unmount and ignores a late initial resolution', async () => {
    let resolve!: (v: boolean) => void;
    mockedInfo.isReduceMotionEnabled.mockReturnValue(new Promise((r) => { resolve = r; }));
    const out = { value: null as boolean | null };
    const screen = await render(<Probe out={out} />);
    await act(async () => { await screen.unmount(); });
    expect(removed).toBe(1);
    // The late resolution must not throw or set state on an unmounted tree.
    await act(async () => { resolve(true); });
    expect(out.value).toBeNull();
  });
});
