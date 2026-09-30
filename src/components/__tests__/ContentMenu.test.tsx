import React from 'react';
import { Share } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ContentMenu } from '../ContentMenu';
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
