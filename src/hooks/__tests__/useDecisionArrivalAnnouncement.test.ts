import { AccessibilityInfo } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { DECISION_ANNOUNCE_DELAY_MS, useDecisionArrivalAnnouncement } from '../useDecisionArrivalAnnouncement';

let announce: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  announce.mockRestore();
  jest.useRealTimers();
});

type Props = { count: number; ready: boolean };
const mount = (initialProps: Props) =>
  renderHook(({ count, ready }: Props) => useDecisionArrivalAnnouncement(count, ready), { initialProps });
const settle = () => act(() => jest.advanceTimersByTime(DECISION_ANNOUNCE_DELAY_MS));

it('stays quiet before the store has loaded and about the count it first loads with', async () => {
  const hook = await mount({ count: 0, ready: false });
  await hook.rerender({ count: 2, ready: false });
  await hook.rerender({ count: 2, ready: true });
  await settle();
  expect(announce).not.toHaveBeenCalled();
});

it('announces a rise once it settles, as one message for a burst', async () => {
  const hook = await mount({ count: 1, ready: true });
  await hook.rerender({ count: 2, ready: true });
  await hook.rerender({ count: 3, ready: true });
  expect(announce).not.toHaveBeenCalled();
  await settle();
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith('2 new decisions waiting');
});

it('says nothing when a decision is settled, and measures the next rise from there', async () => {
  const hook = await mount({ count: 2, ready: true });
  await hook.rerender({ count: 1, ready: true });
  await settle();
  expect(announce).not.toHaveBeenCalled();
  await hook.rerender({ count: 2, ready: true });
  await settle();
  expect(announce).toHaveBeenCalledWith('1 new decision waiting');
});

it('cancels a pending announcement on unmount', async () => {
  const hook = await mount({ count: 0, ready: true });
  await hook.rerender({ count: 1, ready: true });
  await hook.unmount();
  await settle();
  expect(announce).not.toHaveBeenCalled();
});

it('takes a fresh baseline after the store resets (sign-out, then another account)', async () => {
  const hook = await mount({ count: 2, ready: true });
  await hook.rerender({ count: 2, ready: false });
  await hook.rerender({ count: 0, ready: false });
  await hook.rerender({ count: 5, ready: true });
  await settle();
  expect(announce).not.toHaveBeenCalled();
});

it('announces a decision that arrives right after one is settled', async () => {
  const hook = await mount({ count: 2, ready: true });
  await hook.rerender({ count: 1, ready: true });
  await hook.rerender({ count: 2, ready: true });
  await settle();
  expect(announce).toHaveBeenCalledWith('1 new decision waiting');
});
