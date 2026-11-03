import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { RelationshipPicker } from '../RelationshipPicker';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

async function open(props: Partial<React.ComponentProps<typeof RelationshipPicker>> = {}) {
  const onSelect = jest.fn();
  await render(
    <RelationshipPicker visible personName="Sam" current="friend" onSelect={onSelect} onClose={jest.fn()} {...props} />,
  );
  return onSelect;
}

// GOO-918: without the collection grant the picker holds every choice and shows the inline note, and
// typed words stay in the field until the hold lifts.
describe('RelationshipPicker while held', () => {
  it('shows the notice and sends nothing, keeping the typed words', async () => {
    const onSelect = await open({ blocked: true, notice: <Text>collection note</Text> });
    expect(screen.getByText('collection note')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('radio')[0]);
    await fireEvent.changeText(screen.getByLabelText('Custom relationship'), 'Climbing partner');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await fireEvent(screen.getByLabelText('Custom relationship'), 'submitEditing');
    await fireEvent.press(screen.getByText('Clear. Let the app suggest'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Custom relationship').props.value).toBe('Climbing partner');
  });

  it('sends the typed words once the hold lifts', async () => {
    const onSelect = await open();
    await fireEvent.changeText(screen.getByLabelText('Custom relationship'), 'Climbing partner');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(onSelect).toHaveBeenCalledWith('climbing partner');
  });
});

// goodparts-rmr (A11Y-02): the backdrop sits beside the sheet as a sighted-only tap target; the
// sheet is modal to VoiceOver and closes on the escape gesture.
describe('RelationshipPicker under a screen reader', () => {
  it('does not present the backdrop as a button, and closes on a backdrop tap', async () => {
    const onClose = jest.fn();
    await open({ onClose });
    expect(screen.queryByRole('button', { name: 'Close relationship picker' })).toBeNull();
    // Out of the accessibility tree entirely: the default query cannot reach it.
    expect(screen.queryByTestId('relationship-picker-backdrop')).toBeNull();
    const backdrop = screen.getByTestId('relationship-picker-backdrop', { includeHiddenElements: true });
    expect(backdrop.props.accessible).toBe(false);
    expect(backdrop.props.importantForAccessibility).toBe('no');
    await fireEvent.press(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('marks the sheet modal and closes it on the escape gesture', async () => {
    const onClose = jest.fn();
    await open({ onClose });
    const sheet = screen.getByTestId('relationship-picker-sheet');
    expect(sheet.props.accessibilityViewIsModal).toBe(true);
    await fireEvent(sheet, 'accessibilityEscape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
