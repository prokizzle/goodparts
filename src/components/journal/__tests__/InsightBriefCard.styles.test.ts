import { Colors } from '../../../design-tokens/colors';
import { Spacing } from '../../../design-tokens/spacing';
import { makeTypography } from '../../../design-tokens/typography';
import { makeStyles } from '../InsightBriefCard.styles';

it('exports a styles object with expected keys', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.insightCard).toBeDefined();
  expect(styles.readLink).toBeDefined();
});

it('carries no decorative glow blob (baseline-ui: no glows or colour washes)', () => {
  const styles = makeStyles(Colors, makeTypography(Colors)) as Record<string, unknown>;
  expect(styles.insightGlow).toBeUndefined();
});

it('takes card spacing from the Spacing scale', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.insightCard.marginHorizontal).toBe(Spacing.xl);
  expect(styles.insightCard.padding).toBe(Spacing.xl);
});

it('takes the title font family from the themed variants (GOO-435)', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.insightTitle.fontFamily).toBe(makeTypography(Colors).title2.fontFamily);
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
