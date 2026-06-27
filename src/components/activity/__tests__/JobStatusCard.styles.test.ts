import { makeStyles } from '../JobStatusCard.styles';
import { Colors } from '../../../design-tokens/colors';

it('exports a styles object with expected keys', () => {
  const styles = makeStyles(Colors);
  expect(styles.statusCard).toBeDefined();
  expect(styles.overallTrack).toBeDefined();
});
