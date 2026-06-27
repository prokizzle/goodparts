import { Colors } from '../../../design-tokens/colors';
import { makeStyles } from '../InsightBriefCard.styles';

it('exports a styles object with expected keys', () => {
  const styles = makeStyles(Colors);
  expect(styles.insightCard).toBeDefined();
  expect(styles.readLink).toBeDefined();
});
