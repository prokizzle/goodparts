import { Pressable, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { setSheetEntry, takeSheetEntry, useSheetStore } from '../sheetBridge';
import { useSheetRouteHost } from '../useSheetRouteHost';
import { sheetNav } from './sheetHarness';

jest.mock('expo-router', () => require('./sheetHarness').sheetRouterModule());

function Route() {
  const { entry, close } = useSheetRouteHost('more-ways');
  return entry ? (
    <Pressable accessibilityRole="button" accessibilityLabel="Done" onPress={() => close(entry.onDismiss)}>
      <Text>open</Text>
    </Pressable>
  ) : null;
}

beforeEach(() => {
  sheetNav.reset();
  useSheetStore.setState({ entries: {} });
});

// goodparts-i4h: the sheet route's side of the bridge.
describe('useSheetRouteHost', () => {
  it('goes home when opened with nothing to show and nowhere to go back to, as by a deep link', async () => {
    sheetNav.sheetRoutes = new Set(['/more-ways']);
    sheetNav.stack = ['/more-ways'];
    await render(<Route />);
    expect(sheetNav.stack).toEqual(['/']);
  });

  it('goes back when the caller has already closed it', async () => {
    sheetNav.sheetRoutes = new Set(['/more-ways']);
    sheetNav.stack = ['/', '/more-ways'];
    await render(<Route />);
    expect(sheetNav.stack).toEqual(['/']);
  });

  it('closes once, however many times its close is pressed', async () => {
    const onDismiss = jest.fn();
    sheetNav.sheetRoutes = new Set(['/more-ways']);
    sheetNav.stack = ['/', '/more-ways'];
    setSheetEntry('more-ways', { onDismiss });
    await render(<Route />);
    const done = screen.getByRole('button', { name: 'Done' });
    await fireEvent.press(done);
    await fireEvent.press(done);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(sheetNav.stack).toEqual(['/']);
  });

  // While the sheet animates away after the caller closed it, it still shows its rows. A tap then
  // must not go back a second time and pop the screen beneath.
  it('ignores a close pressed while it leaves for the caller', async () => {
    const onDismiss = jest.fn();
    sheetNav.sheetRoutes = new Set(['/more-ways']);
    sheetNav.stack = ['/', '/entry', '/more-ways'];
    setSheetEntry('more-ways', { onDismiss });
    await render(<Route />);
    await act(async () => {
      takeSheetEntry('more-ways');
    });
    expect(sheetNav.stack).toEqual(['/', '/entry']);
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(sheetNav.stack).toEqual(['/', '/entry']);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  // The caller can open the sheet again while the closed route still animates away. The old route
  // unmounting then must not take, or dismiss, the new sheet's entry.
  it('leaves a reopened sheet alone when the old route unmounts', async () => {
    sheetNav.sheetRoutes = new Set(['/more-ways']);
    sheetNav.stack = ['/', '/more-ways'];
    setSheetEntry('more-ways', { onDismiss: jest.fn() });
    const old = await render(<Route />);
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

    const reopened = { onDismiss: jest.fn() };
    await act(async () => {
      setSheetEntry('more-ways', reopened);
    });
    await old.unmount();

    expect(reopened.onDismiss).not.toHaveBeenCalled();
    expect(useSheetStore.getState().entries['more-ways']).toBe(reopened);
  });
});
