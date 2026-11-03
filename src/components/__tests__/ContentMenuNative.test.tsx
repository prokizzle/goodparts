import { Share } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { ContentMenu } from '../ContentMenu.ios';
import type { CopyableField } from '../../services/contentActions';

// goodparts-i4h (HIG-08, MOT-06): on iOS the overflow menu is a native pull-down from its
// ellipsis. The stand-in opens on the trigger and runs an item on press, as the real one does.

jest.mock('@expo/ui/swift-ui', () => require('./swiftUiMenuMock').swiftUiMenuMock());
jest.mock('../../theme/ThemeContext', () => {
  const { Colors: palette } = jest.requireActual('../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette }) };
});
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const FIELDS: CopyableField[] = [
  { id: 'transcript', label: 'Transcript', value: 'I said this.', source: 'you' },
  { id: 'summary', label: 'Summary', value: 'A summary.', source: 'goodparts' },
];

beforeEach(() => jest.clearAllMocks());

it('renders nothing when there is nothing to offer', async () => {
  await render(<ContentMenu fields={[]} contentLabel="entry" />);
  expect(screen.queryByRole('button')).toBeNull();
});

it('names the trigger and says what it holds', async () => {
  await render(<ContentMenu fields={FIELDS} contentLabel="entry" />);
  const trigger = screen.getByRole('button', { name: 'Copy or share this entry' });
  expect(trigger.props.accessibilityHint).toBe('Opens a menu of things you can copy or share');
});

it('offers each copy, marks what GoodParts wrote, then share in its own group', async () => {
  await render(<ContentMenu fields={FIELDS} contentLabel="entry" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Copy or share this entry' }));
  expect(screen.getByRole('button', { name: 'Copy transcript, your words' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Copy summary, written by GoodParts' })).toBeTruthy();
  expect(screen.getByText('GoodParts')).toBeTruthy();
  expect(screen.getAllByTestId('swiftui-divider')).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Copy summary, written by GoodParts' }));
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith('A summary.');
  // The menu closed: its items are gone.
  expect(screen.queryByRole('button', { name: 'Share this entry' })).toBeNull();
});

it('shares from the menu', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await render(<ContentMenu fields={FIELDS} contentLabel="entry" shareHeading="Monday" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Copy or share this entry' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Share this entry' }));
  expect(share).toHaveBeenCalledWith({ message: expect.stringContaining('Monday') });
});

it('draws a destructive action with the system destructive role, and runs it', async () => {
  const onPress = jest.fn();
  await render(
    <ContentMenu
      fields={FIELDS}
      contentLabel="entry"
      actions={[{ id: 'delete', label: 'Delete entry', destructive: true, onPress }]}
      actionsHint="and other actions"
    />,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Copy or share this entry' }));
  expect(screen.getAllByTestId('swiftui-divider')).toHaveLength(2);
  const del = screen.getByRole('button', { name: 'Delete entry' });
  expect(del.props.testID).toBe('swiftui-button-destructive');
  await fireEvent.press(del);
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('puts no divider above a lone action', async () => {
  await render(<ContentMenu fields={[]} contentLabel="prompt" actions={[{ id: 'stop', label: 'Stop asking this', onPress: jest.fn() }]} triggerLabel="Options: a prompt" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Options: a prompt' }));
  expect(screen.queryByTestId('swiftui-divider')).toBeNull();
  expect(screen.getByRole('button', { name: 'Stop asking this' }).props.testID).toBe('swiftui-button-default');
});

it('holds the menu while disabled or busy', async () => {
  const view = await render(<ContentMenu fields={FIELDS} contentLabel="entry" busy />);
  expect(screen.getByRole('button', { name: 'Copy or share this entry' })).toBeDisabled();
  await view.rerender(<ContentMenu fields={FIELDS} contentLabel="entry" disabled />);
  expect(screen.getByRole('button', { name: 'Copy or share this entry' })).toBeDisabled();
  await view.rerender(<ContentMenu fields={FIELDS} contentLabel="entry" />);
  expect(screen.getByRole('button', { name: 'Copy or share this entry' })).not.toBeDisabled();
});
