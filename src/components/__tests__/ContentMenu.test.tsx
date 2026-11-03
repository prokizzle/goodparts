import React from 'react';
import { Share } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ContentMenuPanel as ContentMenu } from '../ContentMenuPanel';
import type { CopyableField } from '../../services/contentActions';

// GOO-787: an unsent letter's entry menu offers copy only. The share row is what the letter's
// "never sent" rule removes; copy stays, since the user's own words pasted where they are typing
// reach no one.

jest.mock('../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const FIELDS: CopyableField[] = [{ id: 'transcript', label: 'Transcript', value: 'Dear you, I see you.', source: 'you' }];

beforeEach(() => jest.clearAllMocks());

it('offers copy and share for shareable content', async () => {
  await render(<ContentMenu fields={FIELDS} contentLabel="entry" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Copy or share this entry' }));
  expect(screen.getByRole('button', { name: 'Copy transcript, your words' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Share this entry' })).toBeTruthy();
});

it('offers copy only, and says so, for content that is never shared', async () => {
  const share = jest.spyOn(Share, 'share');
  await render(<ContentMenu fields={FIELDS} contentLabel="entry" shareable={false} />);
  const trigger = screen.getByRole('button', { name: 'Copy from this entry' });
  expect(trigger.props.accessibilityHint).toBe('Opens a menu of things you can copy');
  await fireEvent.press(trigger);
  expect(screen.getByRole('button', { name: 'Copy transcript, your words' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Share this entry' })).toBeNull();
  expect(screen.queryByText('Share…')).toBeNull();
  expect(share).not.toHaveBeenCalled();
});

// GOO-1040: deleting an entry rides this sheet as a destructive action below copy and share.
it('offers a destructive action below copy and share, in the error ink, and names it in the hint', async () => {
  const onPress = jest.fn();
  const { Colors } = jest.requireActual('../../design-tokens/colors');
  await render(
    <ContentMenu
      fields={FIELDS}
      contentLabel="entry"
      actions={[{ id: 'delete', label: 'Delete entry', destructive: true, onPress }]}
      actionsHint="and other actions"
    />,
  );
  const trigger = screen.getByRole('button', { name: 'Copy or share this entry' });
  expect(trigger.props.accessibilityHint).toBe('Opens a menu of things you can copy or share, and other actions');
  await fireEvent.press(trigger);
  const label = screen.getByText('Delete entry');
  expect(label.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: Colors.errorText })]));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete entry' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('adds no clause for actions without the caller’s words for them', async () => {
  await render(
    <ContentMenu fields={FIELDS} contentLabel="entry" actions={[{ id: 'x', label: 'X', onPress: jest.fn() }]} />,
  );
  const trigger = screen.getByRole('button', { name: 'Copy or share this entry' });
  expect(trigger.props.accessibilityHint).toBe('Opens a menu of things you can copy or share');
});

it('adds no clause when there are no actions, whatever the caller passes', async () => {
  await render(<ContentMenu fields={FIELDS} contentLabel="entry" actionsHint="and other actions" />);
  const trigger = screen.getByRole('button', { name: 'Copy or share this entry' });
  expect(trigger.props.accessibilityHint).toBe('Opens a menu of things you can copy or share');
});

// GOO-1040: while an entry delete runs, the trigger says it is busy, not only disabled, as the
// entry screen's Retry does, so VoiceOver does not read a menu that went dead for no reason.
it('reads as busy and disabled while the caller says work is running', async () => {
  await render(<ContentMenu fields={FIELDS} contentLabel="entry" disabled busy />);
  const trigger = screen.getByRole('button', { name: 'Copy or share this entry' });
  expect(trigger.props.accessibilityState).toEqual({ disabled: true, busy: true });
});

it('is not busy unless the caller says so', async () => {
  await render(<ContentMenu fields={FIELDS} contentLabel="entry" disabled />);
  const trigger = screen.getByRole('button', { name: 'Copy or share this entry' });
  expect(trigger.props.accessibilityState).toEqual({ disabled: true, busy: false });
});

// goodparts-rmr (A11Y-01): the backdrop is a sighted-only tap target beside the sheet, not a
// "Close menu" button wrapping it. VoiceOver stays inside the modal sheet and closes it with the
// escape gesture.
describe('the open sheet under a screen reader', () => {
  async function open() {
    await render(<ContentMenu fields={FIELDS} contentLabel="entry" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Copy or share this entry' }));
  }

  it('does not present the backdrop as a button', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Close menu' })).toBeNull();
    // Out of the accessibility tree entirely: the default query cannot reach it.
    expect(screen.queryByTestId('content-menu-backdrop')).toBeNull();
    const backdrop = screen.getByTestId('content-menu-backdrop', { includeHiddenElements: true });
    expect(backdrop.props.accessible).toBe(false);
    expect(backdrop.props.importantForAccessibility).toBe('no');
  });

  it('closes when the backdrop is tapped', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('content-menu-backdrop', { includeHiddenElements: true }));
    expect(screen.queryByRole('button', { name: 'Share this entry' })).toBeNull();
  });

  it('marks the sheet modal and closes it on the escape gesture', async () => {
    await open();
    const sheet = screen.getByTestId('content-menu-sheet');
    expect(sheet.props.accessibilityViewIsModal).toBe(true);
    await fireEvent(sheet, 'accessibilityEscape');
    expect(screen.queryByRole('button', { name: 'Share this entry' })).toBeNull();
  });
});
