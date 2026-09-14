import { Colors } from '../../../design-tokens/colors';
import { makeJournalScreenStyles } from '../journalScreenStyles';

it('exports journalScreenStyles with expected keys', () => {
  const journalScreenStyles = makeJournalScreenStyles(Colors);
  expect(journalScreenStyles.screen).toBeDefined();
  expect(journalScreenStyles.bottomSpacer).toBeDefined();
  // The full-width accent wash is gone (baseline-ui: no gradient washes).
  expect(journalScreenStyles).not.toHaveProperty('backgroundWash');
});
