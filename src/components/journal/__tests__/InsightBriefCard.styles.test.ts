import { Colors } from '../../../design-tokens/colors';
import { makeTypography } from '../../../design-tokens/typography';
import { makeStyles } from '../InsightBriefCard.styles';

it('exports a styles object with expected keys', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.insightCard).toBeDefined();
  expect(styles.readLink).toBeDefined();
});

it('defaults type when the caller omits it and takes font families from it (GOO-435)', () => {
  // InsightBriefCard.tsx still calls makeStyles(colors); the default keeps the
  // families flowing from the themed variants.
  const styles = makeStyles(Colors, makeTypography(Colors));
  const type = makeTypography(Colors);
  expect(styles.insightTitle.fontFamily).toBe(type.title2.fontFamily);
  expect(styles.insightEyebrow.fontFamily).toBe(type.captionBold.fontFamily);
});

it('accepts an explicit type and keeps the deliberate size and color overrides', () => {
  const styles = makeStyles(Colors, makeTypography(Colors, 1.3));
  // fontFamily is scale-invariant; the 21/25 metrics and role colors here are
  // call-site decisions this migration must not change.
  expect(styles.insightTitle.fontFamily).toBe(makeTypography(Colors).title2.fontFamily);
  expect(styles.insightTitle.fontSize).toBe(21);
  expect(styles.insightTitle.lineHeight).toBe(25);
  expect(styles.insightTitle.color).toBe(Colors.textPrimary);
  expect(styles.insightBody.color).toBe(Colors.textSecondary);
});
