import { Alert } from 'react-native';
import { offerMergeUndo } from '../mergeUndo';

describe('offerMergeUndo', () => {
  let alertSpy: jest.SpyInstance | undefined;
  afterEach(() => {
    alertSpy?.mockRestore();
    jest.clearAllMocks();
  });

  it('does nothing when there is no undoable merge', async () => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const undoMerge = jest.fn();
    await expect(offerMergeUndo('p1', { getUndoableMerge: async () => null, undoMerge })).resolves.toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();
    expect(undoMerge).not.toHaveBeenCalled();
  });

  it('stays silent when the lookup fails (undo is best-effort)', async () => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await expect(
      offerMergeUndo('p1', {
        getUndoableMerge: async () => {
          throw new Error('network');
        },
        undoMerge: jest.fn(),
      }),
    ).resolves.toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('shows an Undo alert and reverses the merge when Undo is tapped', async () => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const undoMerge = jest.fn().mockResolvedValue(undefined);
    await expect(
      offerMergeUndo('p1', {
        getUndoableMerge: async () => ({ mergeId: 'm1', secondaryName: 'The Critic' }),
        undoMerge,
      }),
    ).resolves.toBe(true);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alertSpy.mock.calls[0];
    expect(title).toBe('Parts merged');
    expect(message).toContain('The Critic');
    // Tap "Undo".
    const undo = (buttons as { text: string; onPress?: () => void }[]).find((b) => b.text === 'Undo');
    undo?.onPress?.();
    await Promise.resolve();
    expect(undoMerge).toHaveBeenCalledWith('m1');
  });

  it('uses a generic message when the absorbed part has no name', async () => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await offerMergeUndo('p1', {
      getUndoableMerge: async () => ({ mergeId: 'm1', secondaryName: '' }),
      undoMerge: jest.fn(),
    });
    expect(alertSpy.mock.calls[0][1]).toBe('Parts merged. You can undo this.');
  });

  it('surfaces an error alert when the undo itself fails', async () => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const undoMerge = jest.fn().mockRejectedValue(new Error('boom'));
    await offerMergeUndo('p1', {
      getUndoableMerge: async () => ({ mergeId: 'm1', secondaryName: 'X' }),
      undoMerge,
    });
    const [, , buttons] = alertSpy.mock.calls[0];
    const undo = (buttons as { text: string; onPress?: () => void }[]).find((b) => b.text === 'Undo');
    undo?.onPress?.();
    await new Promise((r) => setTimeout(r, 0));
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertSpy.mock.calls[1][0]).toBe('Could not undo');
  });
});
