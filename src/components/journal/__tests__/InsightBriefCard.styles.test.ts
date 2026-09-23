import { Colors } from '../../../design-tokens/colors';
import { Spacing } from '../../../design-tokens/spacing';
import { Typography, makeTypography } from '../../../design-tokens/typography';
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
  expect(styles.insightTitle.fontFamily).toBe(makeTypography(Colors).title.fontFamily);
});

it('accepts an explicit type and keeps the deliberate size and color overrides', () => {
  const styles = makeStyles(Colors, makeTypography(Colors, 1.3));
  // fontFamily is scale-invariant, and the title's metrics stay fixed at any text scale,
  // as they were before, so the insight never outgrows the 36pt greeting above it.
  expect(styles.insightTitle.fontFamily).toBe(makeTypography(Colors).title.fontFamily);
  expect(styles.insightTitle.fontSize).toBe(Typography.title.fontSize);
  expect(styles.insightTitle.lineHeight).toBe(Typography.title.lineHeight);
  expect(styles.insightTitle.color).toBe(Colors.textPrimary);
  expect(styles.insightBody.color).toBe(Colors.textSecondary);
});

// Spec, Home layout 2: the insight is "shown larger and first". The title takes the scale's
// step for a screen's primary item (28/32), up from an off-scale 21/25.
it('sets the title at the title step of the type scale, larger than it was', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.insightTitle.fontSize).toBe(28);
  expect(styles.insightTitle.lineHeight).toBe(32);
});
