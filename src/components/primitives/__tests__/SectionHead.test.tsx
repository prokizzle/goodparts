import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { HitTarget } from '../../../design-tokens/spacing';
import { SectionHead, SectionLink } from '../SectionHead';

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

describe('SectionHead', () => {
  it('announces its action by the action text when given nothing else', async () => {
    const onAction = jest.fn();
    await render(<SectionHead title="Recent" action="See all" onAction={onAction} />);

    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  // "See all" alone does not say what it opens, and home has two of them.
  it('announces its action by its target when given an action label, and still shows the short text', async () => {
    await render(<SectionHead title="Recent" action="See all" actionLabel="See all entries" onAction={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'See all entries' })).toBeTruthy();
    expect(screen.getByText('See all')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
  });

  // goodparts-rmr (A11Y-14): the VoiceOver Headings rotor finds each section.
  it('presents its title as a heading', async () => {
    await render(<SectionHead title="Recent" />);
    expect(screen.getByRole('header', { name: 'Recent' })).toBeTruthy();
  });

  it('shows no action without both its text and a handler', async () => {
    await render(<SectionHead title="Recent" action="See all" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Recent')).toBeTruthy();
  });
});

describe('SectionLink', () => {
  it('is a full-size button named by its label, or by the accessible name it is given', async () => {
    const onPress = jest.fn();
    await render(<SectionLink label="See all" accessibilityLabel="See all insights" onPress={onPress} />);

    const link = screen.getByRole('button', { name: 'See all insights' });
    expect(StyleSheet.flatten(link.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
    await fireEvent.press(link);
    expect(onPress).toHaveBeenCalledTimes(1);

    await screen.rerender(<SectionLink label="See all" onPress={onPress} />);
    expect(screen.getByRole('button', { name: 'See all' })).toBeTruthy();
  });

  it('draws exactly what a section head draws for its action', async () => {
    await render(
      <>
        <SectionHead title="Recent" action="See all" onAction={jest.fn()} />
        <SectionLink label="See all" onPress={jest.fn()} />
      </>,
    );
    const [inHead, standalone] = screen.getAllByText('See all');
    expect(StyleSheet.flatten(standalone.props.style)).toEqual(StyleSheet.flatten(inHead.props.style));
  });
});
