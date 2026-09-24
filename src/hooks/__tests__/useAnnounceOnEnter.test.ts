import { AccessibilityInfo } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import { useAnnounceOnEnter } from '../useAnnounceOnEnter';

let announce: jest.SpyInstance;
beforeEach(() => {
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => { announce.mockRestore(); });

it('never speaks the state a screen mounts with', async () => {
  await renderHook(() => useAnnounceOnEnter(true, 'Answered'));
  await renderHook(() => useAnnounceOnEnter(false, 'Answered'));
  expect(announce).not.toHaveBeenCalled();
});

it('speaks once each time the state turns on, and stays quiet when it turns off', async () => {
  const hook = await renderHook(({ active }: { active: boolean }) => useAnnounceOnEnter(active, 'Answered'), {
    initialProps: { active: false },
  });
  await hook.rerender({ active: true });
  await hook.rerender({ active: true });
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith('Answered');
  await hook.rerender({ active: false });
  expect(announce).toHaveBeenCalledTimes(1);
  await hook.rerender({ active: true });
  expect(announce).toHaveBeenCalledTimes(2);
});
