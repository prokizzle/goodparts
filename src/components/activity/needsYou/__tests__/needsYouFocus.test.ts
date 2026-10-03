import { useContext } from 'react';
import { renderHook } from '@testing-library/react-native';
import { ACTED_WINDOW_MS, NeedsYouActedContext, focusAfterCountChange, needsYouScrollY } from '../needsYouFocus';

describe('focusAfterCountChange', () => {
  const now = 1_000_000;

  it('focuses the heading when a card goes after an action here and others remain', () => {
    expect(focusAfterCountChange(3, 2, now - 500, now)).toBe('heading');
  });

  it('hands focus to the screen when the last card goes', () => {
    expect(focusAfterCountChange(1, 0, now - 500, now)).toBe('screen');
  });

  it('does nothing without a recent action here', () => {
    expect(focusAfterCountChange(3, 2, null, now)).toBeNull();
    expect(focusAfterCountChange(3, 2, now - ACTED_WINDOW_MS - 1, now)).toBeNull();
  });

  it('does nothing when the count holds or rises', () => {
    expect(focusAfterCountChange(2, 2, now, now)).toBeNull();
    expect(focusAfterCountChange(2, 3, now, now)).toBeNull();
  });
});

describe('needsYouScrollY', () => {
  it('keeps the heading clear of the top inset', () => {
    expect(needsYouScrollY(420, 59, 8)).toBe(353);
  });

  it('never scrolls above the top', () => {
    expect(needsYouScrollY(40, 59, 8)).toBe(0);
  });
});

it('defaults the acted context to a no-op', async () => {
  const { result } = await renderHook(() => useContext(NeedsYouActedContext));
  expect(result.current()).toBeUndefined();
});
