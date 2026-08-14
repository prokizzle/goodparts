import { makeStyles } from '../JobStatusCard.styles';
import { Colors } from '../../../design-tokens/colors';
import { makeTypography } from '../../../design-tokens/typography';

it('exports a styles object with expected keys', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.statusCard).toBeDefined();
  expect(styles.overallTrack).toBeDefined();
});

it('defaults type when the caller omits it and takes the serif family from it (GOO-435)', () => {
  // JobStatusCard.tsx still calls makeStyles(colors); the default keeps the
  // headline's serif family flowing from the themed variants.
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.statusHeadline.fontFamily).toBe(makeTypography(Colors).title2.fontFamily);
});

it('accepts an explicit type and keeps the deliberate size and color overrides', () => {
  const styles = makeStyles(Colors, makeTypography(Colors, 1.3));
  // fontFamily is scale-invariant; the 19/22 metrics and textPrimary color are
  // call-site decisions this migration must not change.
  expect(styles.statusHeadline.fontFamily).toBe(makeTypography(Colors).title2.fontFamily);
  expect(styles.statusHeadline.fontSize).toBe(19);
  expect(styles.statusHeadline.lineHeight).toBe(22);
  expect(styles.statusHeadline.color).toBe(Colors.textPrimary);
});
