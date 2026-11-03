import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Colors } from '../../../design-tokens/colors';
import { formatTime } from '../../../services/reminderPreferences';
import { REMINDER_TIME_LABEL, reminderTimeDate } from '../reminderTime';

// goodparts-3vp (HIG-03, A11Y-15). @expo/ui's views are native, so each is a stub that records the
// props it was given; the tests drive its callbacks as the native side would.
const mockNative: Record<string, Record<string, unknown>> = {};
const mockView = (name: string) => (props: Record<string, unknown> & { children?: React.ReactNode }) => {
  mockNative[name] = props;
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return createElement(View, { testID: name }, props.children);
};
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@expo/ui/swift-ui', () => ({ Host: mockView('Host'), DatePicker: mockView('DatePicker') }));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({
  datePickerStyle: (style: string) => ({ $type: 'datePickerStyle', style }),
  tint: (color: string) => ({ $type: 'tint', color }),
  accessibilityLabel: (label: string) => ({ $type: 'accessibilityLabel', label }),
}));
jest.mock('@expo/ui/jetpack-compose', () => ({ Host: mockView('Host'), TimePickerDialog: mockView('TimePickerDialog') }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette), resolved: 'dark' }) };
});

const { ReminderTimePicker: IosPicker } = jest.requireActual<typeof import('../ReminderTimePicker.ios')>(
  '../ReminderTimePicker.ios',
);
const { ReminderTimePicker: AndroidPicker } = jest.requireActual<typeof import('../ReminderTimePicker.android')>(
  '../ReminderTimePicker.android',
);
// The explicit extension: jest-expo resolves the bare path to the .ios file.
const { ReminderTimePicker: FallbackPicker } = jest.requireActual<typeof import('../ReminderTimePicker')>(
  '../ReminderTimePicker.tsx',
);

beforeEach(() => {
  for (const key of Object.keys(mockNative)) delete mockNative[key];
});

describe('ReminderTimePicker on iOS', () => {
  it('is a compact hour-and-minute DatePicker on the stored time, named and in the app’s scheme', async () => {
    await render(<IosPicker hour={7} minute={30} onChange={jest.fn()} />);
    const picker = mockNative.DatePicker;
    expect(picker.displayedComponents).toEqual(['hourAndMinute']);
    expect(picker.title).toBe('Time');
    const selection = picker.selection as Date;
    expect([selection.getHours(), selection.getMinutes()]).toEqual([7, 30]);
    expect(picker.modifiers).toEqual([
      { $type: 'datePickerStyle', style: 'compact' },
      { $type: 'tint', color: Colors.primary },
      { $type: 'accessibilityLabel', label: REMINDER_TIME_LABEL },
    ]);
    expect(mockNative.Host.colorScheme).toBe('dark');
  });

  it('reports the picked hour and minute in one change', async () => {
    const onChange = jest.fn();
    await render(<IosPicker hour={9} minute={0} onChange={onChange} />);
    await act(async () => (mockNative.DatePicker.onDateChange as (d: Date) => void)(reminderTimeDate(7, 30)));
    expect(onChange).toHaveBeenCalledWith({ hour: 7, minute: 30 });
  });
});

describe('ReminderTimePicker on Android', () => {
  const row = () => screen.getByRole('button', { name: REMINDER_TIME_LABEL });

  it('shows the time on a named button, with no dialog until it is tapped', async () => {
    await render(<AndroidPicker hour={21} minute={5} onChange={jest.fn()} />);
    expect(row().props.accessibilityValue).toEqual({ text: formatTime(21, 5) });
    expect(screen.getByText(formatTime(21, 5))).toBeTruthy();
    expect(mockNative.TimePickerDialog).toBeUndefined();
  });

  it('opens Material’s time dialog on the stored time and saves what it confirms', async () => {
    const onChange = jest.fn();
    await render(<AndroidPicker hour={21} minute={5} onChange={onChange} />);
    await fireEvent.press(row());

    const dialog = mockNative.TimePickerDialog;
    const initial = new Date(dialog.initialDate as string);
    expect([initial.getHours(), initial.getMinutes()]).toEqual([21, 5]);
    expect(dialog).toEqual(expect.objectContaining({ confirmButtonLabel: 'Save', color: Colors.primary }));
    expect(typeof dialog.is24Hour).toBe('boolean');

    await act(async () => (dialog.onDateSelected as (d: Date) => void)(reminderTimeDate(7, 30)));
    expect(onChange).toHaveBeenCalledWith({ hour: 7, minute: 30 });
    expect(screen.queryByTestId('TimePickerDialog')).toBeNull();
  });

  it('closes on dismiss and leaves the time alone', async () => {
    const onChange = jest.fn();
    await render(<AndroidPicker hour={21} minute={5} onChange={onChange} />);
    await fireEvent.press(row());
    await act(async () => (mockNative.TimePickerDialog.onDismissRequest as () => void)());
    expect(screen.queryByTestId('TimePickerDialog')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('ReminderTimePicker fallback', () => {
  it('shows the time under the same name and offers no change', async () => {
    await render(<FallbackPicker hour={7} minute={30} onChange={jest.fn()} />);
    expect(screen.getByLabelText(REMINDER_TIME_LABEL).props.accessibilityValue).toEqual({ text: formatTime(7, 30) });
  });
});
