import { fireEvent, render, screen } from '@testing-library/react-native';
import { AgoCard } from '../AgoCard';
import type { AgoEcho } from '../agoEcho';

jest.mock('../../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../../design-tokens/typography');
  const colors = {
    accent: '#c08a5a', accentText: '#7a5230', surfaceCard: '#fff', surfacePressed: '#ddd',
    textPrimary: '#222', textSecondary: '#555', textMuted: '#999',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
jest.mock('../../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const echo: AgoEcho = { entryId: 'e1', span: 'year', onTheDay: true, label: 'A walk by the water', partName: 'The driver' };

async function renderCard(over: Partial<AgoEcho> = {}) {
  const onOpen = jest.fn();
  const onDismiss = jest.fn();
  await render(<AgoCard echo={{ ...echo, ...over }} onOpen={onOpen} onDismiss={onDismiss} />);
  return { onOpen, onDismiss };
}

describe('AgoCard (GOO-766)', () => {
  it('shows when, the entry and the part, and no count', async () => {
    await renderCard();
    expect(screen.getByText('A year ago today')).toBeTruthy();
    expect(screen.getByText('A walk by the water')).toBeTruthy();
    expect(screen.getByText('The driver was part of it.')).toBeTruthy();
    expect(screen.queryByText(/\d/)).toBeNull();
  });

  it('leaves the part line out when no part was detected', async () => {
    await renderCard({ partName: null, onTheDay: false, span: 'month' });
    expect(screen.getByText('A month ago this week')).toBeTruthy();
    expect(screen.queryByText(/was part of it/)).toBeNull();
  });

  it('opens the source entry on a tap, as one button a screen reader hears whole', async () => {
    const { onOpen, onDismiss } = await renderCard();
    const open = screen.getByRole('button', { name: 'A year ago today. A walk by the water. The driver was part of it.' });
    expect(open.props.accessibilityHint).toBe('Opens the entry');
    await fireEvent.press(open);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('dismisses from its own control', async () => {
    const { onOpen, onDismiss } = await renderCard();
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss this past entry' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });
});
