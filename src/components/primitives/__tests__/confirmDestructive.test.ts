import { Alert, type AlertButton } from 'react-native';

import { confirmDestructive } from '../confirmDestructive';

describe('confirmDestructive', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  afterEach(() => alertSpy.mockRestore());

  function buttons(): AlertButton[] {
    return alertSpy.mock.calls[0][2] as AlertButton[];
  }

  it('shows the title and message with Cancel then a destructive confirm', () => {
    confirmDestructive({ title: 'Delete?', message: 'Gone for good.', confirmLabel: 'Delete', onConfirm: jest.fn() });

    expect(alertSpy).toHaveBeenCalledWith('Delete?', 'Gone for good.', expect.any(Array), { cancelable: true });
    expect(buttons().map(({ text, style }) => ({ text, style }))).toEqual([
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive' },
    ]);
  });

  it('runs onConfirm only when the destructive button is pressed', () => {
    const onConfirm = jest.fn();
    confirmDestructive({ title: 't', message: 'm', confirmLabel: 'Go', onConfirm });

    expect(onConfirm).not.toHaveBeenCalled();
    expect(buttons()[0].onPress).toBeUndefined();
    buttons()[1].onPress?.();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('accepts a custom cancel label', () => {
    confirmDestructive({ title: 't', message: 'm', confirmLabel: 'Go', onConfirm: jest.fn(), cancelLabel: 'Keep' });

    expect(buttons()[0].text).toBe('Keep');
  });
});
