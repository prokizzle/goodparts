import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { Colors, makeRoles, type RoleKey } from '../../../design-tokens/colors';
import { chipLabelColor } from '../../../design-tokens/contrast';
import { PartChip } from '../PartChip';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors: palette, makeRoles: roles } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: palette, roles: roles(palette), type: makeTypography(palette) }) };
});

// A variable, as callers pass it: a literal `role` prop reads as an ARIA role to the linter.
const FIREFIGHTER: RoleKey = 'firefighter';
const EXILE: RoleKey = 'exile';

const style = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as never);

// goodparts-0i1: the role hue keeps the dot and the tint; the label reads at AA on that tint.
describe('PartChip', () => {
  it('keeps the role hue in the tint and draws the label at AA', async () => {
    await render(<PartChip role={FIREFIGHTER} />);
    const label = screen.getByText(makeRoles(Colors).firefighter.label);
    expect(style(label).color).toBe(chipLabelColor(Colors.firefighter, Colors));
    expect(style(label).color).not.toBe(Colors.firefighter);
    expect(style(label.parent!).backgroundColor).toBe(`${Colors.firefighter}24`);
  });

  it('derives the label from a caller tone, such as a part color from the server', async () => {
    await render(<PartChip role={EXILE} label="Quiet one" tone="#9b59b6" compact />);
    expect(style(screen.getByText('Quiet one')).color).toBe(chipLabelColor('#9b59b6', Colors));
  });

  it('falls back to the unknown role for a key that is not a role', async () => {
    await render(<PartChip role={'toString' as never} />);
    expect(style(screen.getByText(makeRoles(Colors).unknown.label)).color).toBe(chipLabelColor(Colors.unknown, Colors));
  });
});
