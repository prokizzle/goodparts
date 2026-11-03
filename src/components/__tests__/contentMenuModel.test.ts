import { Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Sentry from '@sentry/react-native';
import { contentMenuItems, copyContentField, runContentMenuItem, shareContent } from '../contentMenuModel';
import type { CopyableField } from '../../services/contentActions';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const YOURS: CopyableField = { id: 'transcript', label: 'Transcript', value: 'Mine.', source: 'you' };
const MODEL: CopyableField = { id: 'summary', label: 'Summary', value: 'Written.', source: 'goodparts' };

beforeEach(() => jest.clearAllMocks());

describe('contentMenuItems (goodparts-i4h)', () => {
  it('lists copies, then share, then actions, each with its accessible name', () => {
    const del = { id: 'delete', label: 'Delete entry', destructive: true, onPress: jest.fn() };
    const items = contentMenuItems({ fields: [YOURS, MODEL], shareable: true, actions: [del], contentLabel: 'entry' });
    expect(items.map((i) => [i.kind, i.title, i.accessibilityLabel, i.subtitle, i.destructive, i.startsGroup])).toEqual([
      ['copy', 'Copy transcript', 'Copy transcript, your words', undefined, false, false],
      ['copy', 'Copy summary', 'Copy summary, written by GoodParts', 'GoodParts', false, false],
      ['share', 'Share…', 'Share this entry', undefined, false, true],
      ['action', 'Delete entry', 'Delete entry', undefined, true, true],
    ]);
  });

  it('offers no share for content that never leaves, or with no fields', () => {
    expect(contentMenuItems({ fields: [YOURS], shareable: false, actions: [], contentLabel: 'entry' }).map((i) => i.kind)).toEqual(['copy']);
    const stop = { id: 'stop', label: 'Stop asking this', onPress: jest.fn() };
    const items = contentMenuItems({ fields: [], shareable: true, actions: [stop], contentLabel: 'prompt' });
    expect(items.map((i) => [i.kind, i.destructive])).toEqual([['action', false]]);
  });
});

describe('running an item', () => {
  it('copies a field verbatim', async () => {
    await copyContentField(YOURS);
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Mine.');
  });

  it('reports a clipboard that refuses rather than throwing', async () => {
    jest.mocked(Clipboard.setStringAsync).mockRejectedValueOnce(new Error('no'));
    await expect(copyContentField(YOURS)).resolves.toBeUndefined();
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'contentMenu.copy', field: 'transcript' } });
  });

  it('shares the composed text, and reports a share sheet that fails', async () => {
    const share = jest.spyOn(Share, 'share').mockRejectedValueOnce(new Error('gone'));
    await shareContent('Monday', [YOURS]);
    expect(share).toHaveBeenCalledWith({ message: expect.stringContaining('Monday') });
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'contentMenu.share' } });
  });

  it('shares nothing when there is nothing to share', async () => {
    const share = jest.spyOn(Share, 'share');
    await shareContent(null, []);
    expect(share).not.toHaveBeenCalled();
  });

  it('dispatches each kind', () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    const onPress = jest.fn();
    const [copy, shareItem, action] = contentMenuItems({
      fields: [YOURS],
      shareable: true,
      actions: [{ id: 'a', label: 'Act', onPress }],
      contentLabel: 'entry',
    });
    runContentMenuItem(copy, null, [YOURS]);
    runContentMenuItem(shareItem, null, [YOURS]);
    runContentMenuItem(action, null, [YOURS]);
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Mine.');
    expect(share).toHaveBeenCalled();
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
