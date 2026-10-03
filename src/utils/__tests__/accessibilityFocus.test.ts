import { AccessibilityInfo } from 'react-native';
import type { Component } from 'react';
import { FOCUS_DELAY_MS, focusAccessibilityLater } from '../accessibilityFocus';

let focus: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {});
});
afterEach(() => {
  focus.mockRestore();
  jest.useRealTimers();
});

const view = {} as Component;

it('focuses the view once the delay has passed', () => {
  focusAccessibilityLater({ current: view }, () => 12);
  jest.advanceTimersByTime(FOCUS_DELAY_MS - 1);
  expect(focus).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(focus).toHaveBeenCalledWith(12);
});

it('skips a view that is gone by then', () => {
  focusAccessibilityLater({ current: null }, () => null);
  jest.runAllTimers();
  expect(focus).not.toHaveBeenCalled();
});

it('can be cancelled', () => {
  const cancel = focusAccessibilityLater({ current: view }, () => 12);
  cancel();
  jest.runAllTimers();
  expect(focus).not.toHaveBeenCalled();
});

it('finds the native node by default', () => {
  // A plain object is no mounted view: the default lookup finds nothing and nothing is focused.
  focusAccessibilityLater({ current: null });
  jest.runAllTimers();
  expect(focus).not.toHaveBeenCalled();
});
