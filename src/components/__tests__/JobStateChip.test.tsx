import React from 'react';
import { render, screen } from '@testing-library/react-native';

import { JobStateChip } from '../JobStateChip';
import { ColorsDark } from '../../design-tokens/colors';

jest.mock('../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../design-tokens/typography');
  const { ColorsDark: palette } = jest.requireActual('../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const colorOf = (text: string) =>
  Object.assign({}, ...[screen.getByText(text).props.style].flat(3).filter(Boolean)).color;

describe('JobStateChip', () => {
  it('labels a failed job in errorText, not the error fill', async () => {
    await render(<JobStateChip state="failed" />);
    expect(colorOf('Needs you')).toBe(ColorsDark.errorText);
  });

  it('keeps the state tone for other labels', async () => {
    await render(<JobStateChip state="running" compact />);
    expect(colorOf('Working')).not.toBe(ColorsDark.errorText);
  });
});
