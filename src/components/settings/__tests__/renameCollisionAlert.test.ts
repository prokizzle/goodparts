import { RENAME_FAILED, RENAME_CONFLICT, renameCollisionAlert } from '../renameCollisionAlert';

describe('renameCollisionAlert', () => {
  it('offers to merge into the part that holds the name, with Cancel (not a dismissal) to back out', () => {
    const onCancel = jest.fn();
    const onMerge = jest.fn();
    const alert = renameCollisionAlert({ partName: 'Morgan Hale Price', suggestedName: 'Quinn Avery Stone', onCancel, onMerge });

    expect(alert.title).toBe('Name already used');
    expect(alert.message).toBe('Another part already uses “Quinn Avery Stone”. Merge “Morgan Hale Price” into it?');
    expect(alert.buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Merge', 'destructive'],
    ]);
    alert.buttons[0].onPress?.();
    alert.buttons[1].onPress?.();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onMerge).toHaveBeenCalledTimes(1);

    expect(alert.options.cancelable).toBe(true);
    alert.options.onDismiss?.();
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('names the failures', () => {
    expect(RENAME_FAILED).toBe('We couldn’t rename this part. Please try again.');
    expect(RENAME_CONFLICT).toBe('That name conflicts with another part. Please try a different one.');
  });
});
