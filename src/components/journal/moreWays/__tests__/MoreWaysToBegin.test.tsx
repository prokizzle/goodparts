import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { HitTarget } from '../../../../design-tokens/spacing';
import { MoreWaysToBegin } from '../MoreWaysToBegin';
import { MORE_WAYS_COPY } from '../moreWaysEntries';
import { SELF_FINDING_COPY } from '../../../selfFinding/selfFindingCopy';
import { RECALL_COPY } from '../../../recall/recallCopy';
import { LETTER_COPY } from '../../../letter/letterCopy';

// GOO-977: home's one quiet row for the ways to begin that are not a recording, and the sheet it
// opens. The sheet holds screen-reader focus while open and hands it back to the row on dismiss.

const mockPush = jest.fn();
const mockFocusLater = jest.fn((_ref: { current: unknown }) => () => {});
const mockFlags = { useSupabase: true, askJournal: true };

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }) }));
jest.mock('../../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockFlags.useSupabase;
  },
}));
jest.mock('../../../recall/askJournalFlag', () => ({
  get ASK_JOURNAL_ENABLED() {
    return mockFlags.askJournal;
  },
}));
jest.mock('../../../../utils/accessibilityFocus', () => ({
  focusAccessibilityLater: (ref: { current: unknown }) => mockFocusLater(ref),
}));
jest.mock('../../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../../GoodPartsIcon', () => {
  const { View } = jest.requireActual('react-native');
  return { GoodPartsIcon: ({ name }: { name: string }) => <View testID={`icon-${name}`} /> };
});

const trigger = () => screen.getByRole('button', { name: MORE_WAYS_COPY.trigger });
const lastFocusTarget = () => mockFocusLater.mock.calls.at(-1)?.[0].current;

beforeEach(() => {
  jest.clearAllMocks();
  mockFlags.useSupabase = true;
  mockFlags.askJournal = true;
});

describe('MoreWaysToBegin', () => {
  it('is one quiet row, at least a hit target tall, with a trailing chevron', async () => {
    await render(<MoreWaysToBegin />);

    const row = trigger();
    expect(StyleSheet.flatten(row.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
    expect(row.props.accessibilityHint).toBe(MORE_WAYS_COPY.triggerHint);
    expect(screen.getByTestId('icon-chevronRight')).toBeTruthy();
    // The entries themselves stay behind it until it is opened.
    expect(screen.queryByText(SELF_FINDING_COPY.entryAction)).toBeNull();
    expect(mockFocusLater).not.toHaveBeenCalled();
  });

  it('opens a sheet listing each entry with its icon, title and hint as visible text', async () => {
    await render(<MoreWaysToBegin />);
    await fireEvent.press(trigger());

    for (const [title, hint, icon] of [
      [SELF_FINDING_COPY.entryAction, SELF_FINDING_COPY.entryHint, 'feather'],
      [RECALL_COPY.askRowLabel, RECALL_COPY.askRowHint, 'search'],
      [LETTER_COPY.entryAction, LETTER_COPY.entryHint, 'pencil'],
    ]) {
      const row = screen.getByRole('button', { name: title });
      expect(row.props.accessibilityHint).toBe(hint);
      expect(screen.getByText(hint)).toBeTruthy();
      expect(screen.getByTestId(`icon-${icon}`)).toBeTruthy();
      expect(StyleSheet.flatten(row.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
      // Left-aligned, unlike the centred rows they replace.
      expect(StyleSheet.flatten(row.props.style).justifyContent).toBe('flex-start');
    }
  });

  it('marks the sheet modal and moves focus to its heading when it opens', async () => {
    await render(<MoreWaysToBegin />);
    await fireEvent.press(trigger());

    expect(screen.getByRole('header', { name: MORE_WAYS_COPY.trigger })).toBeTruthy();
    expect(screen.getByTestId('more-ways-sheet').props.accessibilityViewIsModal).toBe(true);
    expect(mockFocusLater).toHaveBeenCalledTimes(1);
    expect(lastFocusTarget()).toBeTruthy();
  });

  it('bounds the sheet and scrolls its options, so large text never hides one or Close', async () => {
    await render(<MoreWaysToBegin />);
    await fireEvent.press(trigger());

    const sheet = StyleSheet.flatten(screen.getByTestId('more-ways-sheet').props.style);
    expect(sheet.maxHeight).toBe('80%');
    const scroll = screen.getByTestId('more-ways-options');
    expect(scroll.type).toBe('RCTScrollView');
    // Close lives in the fixed header, outside the scroll area.
    expect(screen.getByRole('button', { name: MORE_WAYS_COPY.close })).toBeTruthy();
  });

  it('keeps the sheet clear of the home indicator', async () => {
    await render(<MoreWaysToBegin />);
    await fireEvent.press(trigger());

    const sheet = StyleSheet.flatten(screen.getByTestId('more-ways-sheet').props.style);
    expect(sheet.paddingBottom).toBeGreaterThanOrEqual(34);
  });

  it.each([
    ['the close button', () => screen.getByRole('button', { name: MORE_WAYS_COPY.close })],
    // Hidden from screen readers on purpose (Close is the accessible way out), so the query has
    // to include hidden elements.
    ['the backdrop', () => screen.getByTestId('more-ways-backdrop', { includeHiddenElements: true })],
  ])('closes from %s and returns focus to the row', async (_how, control) => {
    await render(<MoreWaysToBegin />);
    await fireEvent.press(trigger());
    const headingNode = lastFocusTarget();

    await fireEvent.press(control());

    expect(screen.queryByText(SELF_FINDING_COPY.entryHint)).toBeNull();
    expect(mockFocusLater).toHaveBeenCalledTimes(2);
    expect(lastFocusTarget()).not.toBe(headingNode);
    expect(lastFocusTarget()).toBeTruthy();
  });

  it('closes on the platform back action and returns focus to the row', async () => {
    await render(<MoreWaysToBegin />);
    await fireEvent.press(trigger());

    await fireEvent(screen.getByTestId('more-ways-modal'), 'requestClose');

    expect(screen.queryByText(SELF_FINDING_COPY.entryHint)).toBeNull();
    expect(mockFocusLater).toHaveBeenCalledTimes(2);
  });

  it.each([
    [SELF_FINDING_COPY.entryAction, '/self-finding'],
    [RECALL_COPY.askRowLabel, '/ask'],
    [LETTER_COPY.entryAction, '/letter'],
  ])('opens %s, leaving focus to the screen it pushes', async (title, route) => {
    await render(<MoreWaysToBegin />);
    await fireEvent.press(trigger());

    await fireEvent.press(screen.getByRole('button', { name: title }));

    expect(mockPush).toHaveBeenCalledWith(route);
    expect(screen.queryByText(SELF_FINDING_COPY.entryHint)).toBeNull();
    // Only the heading's focus move on open: the pushed screen takes focus, not the row behind it.
    expect(mockFocusLater).toHaveBeenCalledTimes(1);
  });

  it('leaves ask your journal out while its flag is off', async () => {
    mockFlags.askJournal = false;
    await render(<MoreWaysToBegin />);
    await fireEvent.press(trigger());

    expect(screen.queryByText(RECALL_COPY.askRowLabel)).toBeNull();
    expect(screen.getByText(SELF_FINDING_COPY.entryAction)).toBeTruthy();
  });

  it('hides the row when there is nothing behind it (the Firebase fallback)', async () => {
    mockFlags.useSupabase = false;
    await render(<MoreWaysToBegin />);

    expect(screen.queryByText(MORE_WAYS_COPY.trigger)).toBeNull();
  });
});
