import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PartAppearanceList, type PartAppearance } from '../PartAppearanceList';
import { HitTarget } from '../../../design-tokens/spacing';

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

type FocusEffect = () => void | (() => void);
type FocusEntry = { effect: FocusEffect; cleanup: void | (() => void) };
// Every mounted focus effect, so a test can blur and refocus the screen the way react-navigation
// does: blur runs each effect's cleanup, focus runs the effect again.
const mockFocusEntries = new Set<FocusEntry>();

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useFocusEffect: (effect: FocusEffect) =>
      useEffect(() => {
        const entry: FocusEntry = { effect, cleanup: effect() };
        mockFocusEntries.add(entry);
        return () => {
          mockFocusEntries.delete(entry);
          entry.cleanup?.();
        };
      }, [effect]),
  };
});

const blurScreen = () =>
  act(() => {
    mockFocusEntries.forEach((entry) => {
      entry.cleanup?.();
      entry.cleanup = undefined;
    });
  });
const focusScreen = () =>
  act(() => {
    mockFocusEntries.forEach((entry) => {
      entry.cleanup = entry.effect();
    });
  });

const appearances = (n: number): PartAppearance[] =>
  Array.from({ length: n }, (_, i) => ({
    entryId: `e${i}`,
    quote: `Quote number ${i}`,
    sentiment: null,
    stance: null,
    createdAt: '2026-08-01T10:00:00Z',
  }));

const quoteTexts = () => screen.queryAllByText(/^“Quote number \d+”$/).map((n) => n.props.children);

describe('PartAppearanceList (GOO-987)', () => {
  it('shows the first three quotes and a Show all control carrying the count', async () => {
    await render(<PartAppearanceList appearances={appearances(7)} cap={100} onOpen={jest.fn()} />);

    expect(quoteTexts()).toEqual(['“Quote number 0”', '“Quote number 1”', '“Quote number 2”']);
    const toggle = screen.getByRole('button', { name: 'Show all 7 places this part showed up' });
    expect(toggle.props.accessibilityState).toEqual(expect.objectContaining({ expanded: false }));
    expect(screen.getByText('Show all (7)')).toBeTruthy();
    expect(StyleSheet.flatten(toggle.props.style).minHeight).toBe(HitTarget);
  });

  it('expands to every quote, then collapses back with Show fewer', async () => {
    await render(<PartAppearanceList appearances={appearances(7)} cap={100} onOpen={jest.fn()} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Show all 7 places this part showed up' }));
    expect(quoteTexts()).toHaveLength(7);
    const fewer = screen.getByRole('button', { name: 'Show fewer: the first 3 of 7 places this part showed up' });
    expect(fewer.props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
    expect(screen.getByText('Show fewer')).toBeTruthy();

    await fireEvent.press(fewer);
    expect(quoteTexts()).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Show all 7 places this part showed up' })).toBeTruthy();
  });

  // The part screen stays mounted under a pushed entry, so Back would otherwise return to an
  // expanded list. Leaving the screen collapses it, out of sight, before it is seen again.
  it('collapses again after the screen loses focus and comes back', async () => {
    await render(<PartAppearanceList appearances={appearances(7)} cap={100} onOpen={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('appearance-toggle'));
    expect(quoteTexts()).toHaveLength(7);

    await blurScreen();
    await focusScreen();

    expect(quoteTexts()).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Show all 7 places this part showed up' })).toBeTruthy();
  });

  // Focus: the toggle is one element whose label and state change in place, so a screen reader
  // stays on it rather than losing focus to a remounted control.
  it('keeps the same toggle element across a toggle', async () => {
    await render(<PartAppearanceList appearances={appearances(5)} cap={100} onOpen={jest.fn()} />);
    const before = screen.getByTestId('appearance-toggle');
    await fireEvent.press(before);
    expect(screen.getByTestId('appearance-toggle')).toBe(before);
  });

  it.each([1, 3])('shows all %i quotes with no toggle when they fit', async (n) => {
    await render(<PartAppearanceList appearances={appearances(n)} cap={100} onOpen={jest.fn()} />);
    expect(quoteTexts()).toHaveLength(n);
    expect(screen.queryByTestId('appearance-toggle')).toBeNull();
  });

  it('notes the cap only once the full capped list is shown', async () => {
    await render(<PartAppearanceList appearances={appearances(4)} cap={4} onOpen={jest.fn()} />);
    expect(screen.queryByText('Showing the 4 most recent.')).toBeNull();
    await fireEvent.press(screen.getByTestId('appearance-toggle'));
    expect(screen.getByText('Showing the 4 most recent.')).toBeTruthy();
  });

  it('opens the entry a row came from', async () => {
    const onOpen = jest.fn();
    await render(<PartAppearanceList appearances={appearances(2)} cap={100} onOpen={onOpen} />);
    await fireEvent.press(screen.getByText('“Quote number 1”'));
    expect(onOpen).toHaveBeenCalledWith('e1');
  });

  it('labels a row with its stance, and falls back when it has no date or quote', async () => {
    await render(
      <PartAppearanceList
        appearances={[{ entryId: 'e9', quote: null, sentiment: null, stance: 'curious', createdAt: null }]}
        cap={100}
        onOpen={jest.fn()}
      />,
    );
    expect(screen.getByText('Entry')).toBeTruthy();
    expect(screen.getByText('curious')).toBeTruthy();
    expect(screen.getByLabelText('Open the entry from this appearance. How you met this part: curious.')).toBeTruthy();
  });

  it('dates a quote from imported writing by when it was written, marks it, and orders it by that date (GOO-784)', async () => {
    const onOpen = jest.fn();
    await render(
      <PartAppearanceList
        appearances={[
          // Kept today, so linked today; written years ago.
          { entryId: 'imp', quote: 'Synthetic old line', sentiment: null, stance: null, createdAt: '2026-10-08T09:00:00Z', source: 'import', occurredAt: '2019-03-04T12:00:00Z' },
          { entryId: 'take', quote: 'Synthetic lived line', sentiment: null, stance: null, createdAt: '2026-10-01T09:00:00Z', source: 'take' },
        ]}
        cap={100}
        onOpen={onOpen}
      />,
    );
    const quotes = screen.queryAllByText(/^“Synthetic .+”$/).map((n) => n.props.children);
    expect(quotes).toEqual(['“Synthetic lived line”', '“Synthetic old line”']);
    expect(screen.getByText('Mon, Mar 4')).toBeTruthy();
    expect(screen.queryByText('Thu, Oct 8')).toBeNull();
    expect(screen.getAllByText('From your past writing')).toHaveLength(1);
    await fireEvent.press(screen.getByLabelText('Open the entry from Mon, Mar 4, from your past writing'));
    expect(onOpen).toHaveBeenCalledWith('imp');
  });

  it('speaks an undated import as past writing, never "from Imported" (GOO-784)', async () => {
    const onOpen = jest.fn();
    await render(
      <PartAppearanceList
        appearances={[{ entryId: 'imp', quote: 'Synthetic undated line', sentiment: null, stance: null, createdAt: '2026-10-08T09:00:00Z', source: 'import' }]}
        cap={100}
        onOpen={onOpen}
      />,
    );
    expect(screen.getByText('Imported')).toBeTruthy();
    expect(screen.queryByLabelText(/from Imported/)).toBeNull();
    await fireEvent.press(screen.getByLabelText('Open the entry from your past writing'));
    expect(onOpen).toHaveBeenCalledWith('imp');
  });
});
