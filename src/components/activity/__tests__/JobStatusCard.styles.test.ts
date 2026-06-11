import { styles } from '../JobStatusCard.styles';

it('exports a styles object with expected keys', () => {
  expect(styles.statusCard).toBeDefined();
  expect(styles.overallTrack).toBeDefined();
});
