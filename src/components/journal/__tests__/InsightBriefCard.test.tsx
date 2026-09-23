import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Insight } from '../../../data/model';
import { InsightBriefCard } from '../InsightBriefCard';

jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual('../../../design-tokens/colors');
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// Speech playback has its own suite; this one is about the card that leads home.
jest.mock('../InsightPlayButton', () => ({ InsightPlayButton: () => null }));

const insight: Insight = {
  id: 'i1',
  type: 'pattern',
  title: 'The Critic softened this week',
  body: 'Three entries in a row, the Critic spoke up and then let you finish the thought.',
  priority: 1,
  isRead: false,
  evidence: [],
  parts: [],
};

// Home no longer has a "Today's brief" heading, so the card must not name one.
it('names itself as the insight it opens', async () => {
  const onPress = jest.fn();
  await render(<InsightBriefCard insight={insight} onPress={onPress} />);

  await fireEvent.press(screen.getByRole('button', { name: `Open insight: ${insight.title}` }));

  expect(onPress).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText(/today's brief/i)).toBeNull();
});

// Spec, Home layout 2: the insight is "shown larger and first". It leads the screen now, so it
// gets more room for its title and body than it had under the old section head.
it('gives the title three lines and the body five before clamping', async () => {
  await render(<InsightBriefCard insight={insight} onPress={jest.fn()} />);

  expect(screen.getByText(insight.title).props.numberOfLines).toBe(3);
  expect(screen.getByText(insight.body).props.numberOfLines).toBe(5);
});
