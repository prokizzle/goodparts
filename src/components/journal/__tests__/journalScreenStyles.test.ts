import { Colors } from '../../../design-tokens/colors';
import { makeJournalScreenStyles } from '../journalScreenStyles';

it('exports journalScreenStyles with expected keys', () => {
  const journalScreenStyles = makeJournalScreenStyles(Colors);
  expect(journalScreenStyles.backgroundWash).toBeDefined();
  expect(journalScreenStyles.threadSpacer).toBeDefined();
  expect(journalScreenStyles.bottomSpacer).toBeDefined();
});
