import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { HitTarget, Spacing } from '../../../../design-tokens/spacing';
import { MoreWaysToBegin } from '../MoreWaysToBegin';
import MoreWaysSheetRoute from '../../../../../app/more-ways';
import { SheetHarness, sheetNav } from '../../../sheets/__tests__/sheetHarness';
import { MORE_WAYS_COPY } from '../moreWaysEntries';
import { SELF_FINDING_COPY } from '../../../selfFinding/selfFindingCopy';
import { RECALL_COPY } from '../../../recall/recallCopy';
import { LETTER_COPY } from '../../../letter/letterCopy';

// GOO-977: home's one quiet row for the ways to begin that are not a recording, and the sheet it
// opens. The sheet holds screen-reader focus while open and hands it back to the row on dismiss.
// Since goodparts-i4h the sheet is a native formSheet route; the harness stands in for the stack.

const mockFocusLater = jest.fn((_ref: { current: unknown }) => () => {});
const mockFlags = { askJournal: true };

jest.mock('expo-router', () => require('../../../sheets/__tests__/sheetHarness').sheetRouterModule());
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
  SafeAreaView: jest.requireActual('react-native').View,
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

const ROUTES = { '/more-ways': MoreWaysSheetRoute };
const renderRow = () =>
  render(
    <SheetHarness routes={ROUTES}>
      <MoreWaysToBegin />
    </SheetHarness>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  sheetNav.reset();
  mockFlags.askJournal = true;
});

describe('MoreWaysToBegin', () => {
  it('is one quiet row, at least a hit target tall, with a trailing chevron', async () => {
    await renderRow();

    const row = trigger();
    expect(StyleSheet.flatten(row.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
    expect(row.props.accessibilityHint).toBe(MORE_WAYS_COPY.triggerHint);
    expect(screen.getByTestId('icon-chevronRight')).toBeTruthy();
    // The entries themselves stay behind it until it is opened.
    expect(screen.queryByText(SELF_FINDING_COPY.entryAction)).toBeNull();
    expect(mockFocusLater).not.toHaveBeenCalled();
  });

  it('opens a sheet listing each entry with its icon, title and hint as visible text', async () => {
    await renderRow();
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
    await renderRow();
    await fireEvent.press(trigger());

    expect(screen.getByRole('header', { name: MORE_WAYS_COPY.trigger })).toBeTruthy();
    expect(screen.getByTestId('more-ways-sheet').props.accessibilityViewIsModal).toBe(true);
    expect(mockFocusLater).toHaveBeenCalledTimes(1);
    expect(lastFocusTarget()).toBeTruthy();
  });

  it('opens as the formSheet route, and scrolls its options, so large text never hides one or Close', async () => {
    await renderRow();
    await fireEvent.press(trigger());

    expect(sheetNav.pushed).toEqual(['/more-ways']);
    const scroll = screen.getByTestId('more-ways-options');
    expect(scroll.type).toBe('RCTScrollView');
    // Bounces only when the options overflow (MOT-13).
    expect(scroll.props.alwaysBounceVertical).toBe(false);
    // Close lives in the fixed header, outside the scroll area.
    expect(screen.getByRole('button', { name: MORE_WAYS_COPY.close })).toBeTruthy();
  });

  // With large text the rows can outgrow the screen; the capped sheet then scrolls its list
  // rather than clipping the last options.
  it('lets the options shrink to a capped sheet and scroll', async () => {
    await renderRow();
    await fireEvent.press(trigger());

    expect(StyleSheet.flatten(screen.getByTestId('more-ways-sheet').props.style).flexShrink).toBe(1);
    expect(StyleSheet.flatten(screen.getByTestId('more-ways-options').props.style).flexShrink).toBe(1);
  });

  // The home-indicator inset comes from the sheet's SafeAreaView, which measures the real overlap
  // (none while an iOS 26 sheet floats clear of it); the style adds only the design padding.
  it('pads its last row by the design spacing and leaves the inset to the safe area', async () => {
    await renderRow();
    await fireEvent.press(trigger());

    const sheet = StyleSheet.flatten(screen.getByTestId('more-ways-sheet').props.style);
    expect(sheet.paddingBottom).toBe(Spacing.lg);
  });

  it('closes from the close button and returns focus to the row', async () => {
    await renderRow();
    await fireEvent.press(trigger());
    const headingNode = lastFocusTarget();

    await fireEvent.press(screen.getByRole('button', { name: MORE_WAYS_COPY.close }));

    expect(sheetNav.stack).toEqual(['/']);
    expect(screen.queryByText(SELF_FINDING_COPY.entryHint)).toBeNull();
    expect(mockFocusLater).toHaveBeenCalledTimes(2);
    expect(lastFocusTarget()).not.toBe(headingNode);
    expect(lastFocusTarget()).toBeTruthy();
  });

  // The system sheet's own ways out: a swipe down, and the platform back action.
  it('closes on a swipe down and returns focus to the row', async () => {
    await renderRow();
    await fireEvent.press(trigger());

    await act(() => sheetNav.swipeDown());

    expect(screen.queryByText(SELF_FINDING_COPY.entryHint)).toBeNull();
    expect(mockFocusLater).toHaveBeenCalledTimes(2);
    // Opening again works: the bridge was left clean.
    await fireEvent.press(trigger());
    expect(screen.getByText(SELF_FINDING_COPY.entryHint)).toBeTruthy();
  });

  it.each([
    [SELF_FINDING_COPY.entryAction, '/self-finding'],
    [RECALL_COPY.askRowLabel, '/ask'],
    [LETTER_COPY.entryAction, '/letter'],
  ])('opens %s, leaving focus to the screen it pushes', async (title, route) => {
    await renderRow();
    await fireEvent.press(trigger());

    await fireEvent.press(screen.getByRole('button', { name: title }));

    // The sheet goes first, so the screen lands on the stack, not inside the sheet.
    expect(sheetNav.pushed).toEqual(['/more-ways', route]);
    expect(sheetNav.stack).toEqual(['/', route]);
    expect(screen.queryByText(SELF_FINDING_COPY.entryHint)).toBeNull();
    // Only the heading's focus move on open: the pushed screen takes focus, not the row behind it.
    expect(mockFocusLater).toHaveBeenCalledTimes(1);
  });

  it('leaves ask your journal out while its flag is off', async () => {
    mockFlags.askJournal = false;
    await renderRow();
    await fireEvent.press(trigger());

    expect(screen.queryByText(RECALL_COPY.askRowLabel)).toBeNull();
    expect(screen.getByText(SELF_FINDING_COPY.entryAction)).toBeTruthy();
  });
});
