import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { RelationshipPicker } from '../RelationshipPicker';
import RelationshipPickerRoute from '../../../../app/relationship-picker';
import { SheetHarness, sheetNav } from '../../sheets/__tests__/sheetHarness';

// Since goodparts-i4h the picker is a native formSheet route; the harness stands in for the stack.
jest.mock('expo-router', () => require('../../sheets/__tests__/sheetHarness').sheetRouterModule());
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

type Props = React.ComponentProps<typeof RelationshipPicker>;
const ROUTES = { '/relationship-picker': RelationshipPickerRoute };

/** Mention detail's side: it owns `visible`, closing on a choice as the screen does. */
function Screen(props: Partial<Props> & { onSelect: Props['onSelect']; onClose: Props['onClose'] }) {
  const [visible, setVisible] = React.useState(true);
  return (
    <RelationshipPicker
      visible={visible}
      personName="Sam"
      current="friend"
      {...props}
      onSelect={(value) => {
        setVisible(false);
        props.onSelect(value);
      }}
      onClose={() => {
        setVisible(false);
        props.onClose();
      }}
    />
  );
}

async function open(props: Partial<Props> = {}) {
  const onSelect = jest.fn();
  const onClose = jest.fn();
  const view = await render(
    <SheetHarness routes={ROUTES}>
      <Screen onSelect={onSelect} onClose={onClose} {...props} />
    </SheetHarness>,
  );
  return { onSelect, onClose, view };
}

beforeEach(() => sheetNav.reset());

describe('RelationshipPicker as a sheet route', () => {
  it('opens the formSheet route with its options', async () => {
    await open();
    expect(sheetNav.pushed).toEqual(['/relationship-picker']);
    expect(screen.getByText('How do you know Sam?')).toBeTruthy();
    expect(screen.getAllByRole('radio').length).toBeGreaterThan(0);
  });

  it('closes the sheet before it hands back a choice', async () => {
    const { onSelect } = await open();
    await fireEvent.press(screen.getAllByRole('radio')[0]);
    expect(sheetNav.stack).toEqual(['/']);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('How do you know Sam?')).toBeNull();
  });

  it('clears a correction', async () => {
    const { onSelect } = await open();
    await fireEvent.press(screen.getByText('Clear. Let the app suggest'));
    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it('closes on a swipe down, telling the screen once', async () => {
    const { onClose, onSelect } = await open();
    await act(() => sheetNav.swipeDown());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('leaves when the screen closes it', async () => {
    const { view, onClose } = await open();
    await view.rerender(
      <SheetHarness routes={ROUTES}>
        <RelationshipPicker visible={false} personName="Sam" onSelect={jest.fn()} onClose={onClose} />
      </SheetHarness>,
    );
    expect(sheetNav.stack).toEqual(['/']);
    expect(onClose).not.toHaveBeenCalled();
  });
});

// GOO-918: without the collection grant the picker holds every choice and shows the inline note, and
// typed words stay in the field until the hold lifts.
describe('RelationshipPicker while held', () => {
  it('shows the notice and sends nothing, keeping the typed words', async () => {
    const { onSelect } = await open({ blocked: true, notice: <Text>collection note</Text> });
    expect(screen.getByText('collection note')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('radio')[0]);
    await fireEvent.changeText(screen.getByLabelText('Custom relationship'), 'Climbing partner');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await fireEvent(screen.getByLabelText('Custom relationship'), 'submitEditing');
    await fireEvent.press(screen.getByText('Clear. Let the app suggest'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(sheetNav.stack).toEqual(['/', '/relationship-picker']);
    expect(screen.getByLabelText('Custom relationship').props.value).toBe('Climbing partner');
  });

  it('sends the typed words once the hold lifts while the sheet is open', async () => {
    const onSelect = jest.fn();
    const view = await render(
      <SheetHarness routes={ROUTES}>
        <Screen blocked notice={<Text>collection note</Text>} onSelect={onSelect} onClose={jest.fn()} />
      </SheetHarness>,
    );
    await fireEvent.changeText(screen.getByLabelText('Custom relationship'), 'Climbing partner');
    // The grant arrives while the sheet is up: the route gets the screen's new props.
    await view.rerender(
      <SheetHarness routes={ROUTES}>
        <Screen onSelect={onSelect} onClose={jest.fn()} />
      </SheetHarness>,
    );
    expect(screen.queryByText('collection note')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(onSelect).toHaveBeenCalledWith('climbing partner');
  });

  it('drops a draft when dismissed, so it does not come back on the next open', async () => {
    const { view } = await open();
    await fireEvent.changeText(screen.getByLabelText('Custom relationship'), 'Climbing partner');
    await act(() => sheetNav.swipeDown());
    await view.rerender(
      <SheetHarness routes={ROUTES}>
        <Screen key="again" onSelect={jest.fn()} onClose={jest.fn()} />
      </SheetHarness>,
    );
    expect(screen.getByLabelText('Custom relationship').props.value).toBe('');
  });
});

// goodparts-rmr (A11Y-02): the sheet is modal to VoiceOver and closes on the escape gesture.
describe('RelationshipPicker under a screen reader', () => {
  it('marks the sheet modal and closes it on the escape gesture', async () => {
    const { onClose } = await open();
    const sheet = screen.getByTestId('relationship-picker-sheet');
    expect(sheet.props.accessibilityViewIsModal).toBe(true);
    await fireEvent(sheet, 'accessibilityEscape');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sheetNav.stack).toEqual(['/']);
  });
});
