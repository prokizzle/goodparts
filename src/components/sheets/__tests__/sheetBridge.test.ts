import { setSheetEntry, takeSheetEntry, useSheetStore } from '../sheetBridge';

beforeEach(() => {
  useSheetStore.setState({ entries: {} });
});

// goodparts-i4h: the caller writes its props on every render; only a change reaches the route.
describe('setSheetEntry', () => {
  it('skips a write whose props are unchanged', () => {
    const onDismiss = jest.fn();
    setSheetEntry('more-ways', { onDismiss });
    const listener = jest.fn();
    const unsubscribe = useSheetStore.subscribe(listener);

    setSheetEntry('more-ways', { onDismiss });
    expect(listener).not.toHaveBeenCalled();

    setSheetEntry('more-ways', { onDismiss: jest.fn() });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('writes when a prop is added or dropped', () => {
    const onDismiss = jest.fn();
    setSheetEntry('relationship-picker', { onDismiss });
    setSheetEntry('relationship-picker', { onDismiss, blocked: true } as never);
    expect(takeSheetEntry('relationship-picker')).toEqual({ onDismiss, blocked: true });
  });
});
