import { makeStyles } from '../PaywallView.styles';
import { Colors } from '../../design-tokens/colors';
import { makeTypography } from '../../design-tokens/typography';

const styles = makeStyles(Colors, makeTypography(Colors));

it('exports a styles object with expected keys', () => {
  expect(styles.root).toBeDefined();
  expect(styles.productList).toBeDefined();
});

it('restoreText carries captionBold metrics with the primary color kept as an explicit override', () => {
  expect(styles.restoreText.fontFamily).toBe('DMSans-Bold');
  expect(styles.restoreText.color).toBe(Colors.primary);
});
