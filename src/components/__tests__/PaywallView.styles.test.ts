import { makeStyles } from '../PaywallView.styles';
import { Colors } from '../../design-tokens/colors';

const styles = makeStyles(Colors);

it('exports a styles object with expected keys', () => {
  expect(styles.root).toBeDefined();
  expect(styles.productList).toBeDefined();
});
