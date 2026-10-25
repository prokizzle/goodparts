import { render, screen } from '@testing-library/react-native';
import { PartHowItHasBeen } from '../PartHowItHasBeen';
import type { StanceAppearance } from '../partMonthSummary';

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const lived = (month: string, stance: string, day = 15): StanceAppearance => ({
  entryId: `${month}-${day}-${stance}`,
  createdAt: `${month}-${String(day).padStart(2, '0')}T12:00:00`,
  stance,
});

const OVER_THE_GATE = [
  lived('2026-08', 'blended'),
  lived('2026-09', 'observing'),
  lived('2026-08', 'blended', 20),
  lived('2026-10', 'curious'),
  lived('2026-10', 'compassionate', 20),
];

describe('PartHowItHasBeen (GOO-603)', () => {
  it('shows the title and the earlier and lately rows, each read as one element', async () => {
    await render(<PartHowItHasBeen appearances={OVER_THE_GATE} cap={100} />);
    expect(screen.getByText('How this part has been')).toBeTruthy();
    expect(screen.getByText('Earlier (Aug–Sep)')).toBeTruthy();
    expect(screen.getByText('blended, observing')).toBeTruthy();
    expect(screen.getByText('Lately (Oct)')).toBeTruthy();
    expect(screen.getByText('curious, compassionate')).toBeTruthy();
    expect(screen.getByLabelText('Lately (Oct): curious, compassionate')).toBeTruthy();
  });

  it('renders nothing at all below the gate', async () => {
    await render(<PartHowItHasBeen appearances={OVER_THE_GATE.slice(0, 4)} cap={100} />);
    expect(screen.queryByText('How this part has been')).toBeNull();
    expect(screen.toJSON()).toBeNull();
  });
});
