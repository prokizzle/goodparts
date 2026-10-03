import { AccessibilityInfo, Platform } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import { useAnnounceError } from '../useAnnounceError';

let announce: jest.SpyInstance;
const os = Platform.OS;
beforeEach(() => {
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  announce.mockRestore();
  Platform.OS = os;
});

type Props = { message: string | null };
const mount = (initialProps: Props) =>
  renderHook(({ message }: Props) => useAnnounceError(message), { initialProps });

it('announces an error once when it appears on iOS', async () => {
  Platform.OS = 'ios';
  const hook = await mount({ message: null });
  expect(announce).not.toHaveBeenCalled();
  await hook.rerender({ message: 'We couldn’t save that.' });
  await hook.rerender({ message: 'We couldn’t save that.' });
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith('We couldn’t save that.');
});

it('leaves Android to the live region', async () => {
  Platform.OS = 'android';
  await mount({ message: 'We couldn’t save that.' });
  expect(announce).not.toHaveBeenCalled();
});
