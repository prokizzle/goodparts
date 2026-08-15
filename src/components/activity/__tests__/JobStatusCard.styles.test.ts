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
  expect(styles.statusHeadline.fontFamily).toBe(makeTypography(Colors).title3.fontFamily);
});

it('accepts an explicit type; the headline tracks title3 INCLUDING the text scale', () => {
  const scaled = makeTypography(Colors, 1.3);
  const styles = makeStyles(Colors, scaled);
  // GOO-446 re-pinned: the fixed 19/22 serif sat below the title3 floor AND
  // ignored the user's text-size setting; the headline now derives every
  // metric from the scaled variant.
  expect(styles.statusHeadline.fontFamily).toBe(scaled.title3.fontFamily);
  expect(styles.statusHeadline.fontSize).toBe(scaled.title3.fontSize);
  expect(styles.statusHeadline.lineHeight).toBe(scaled.title3.lineHeight);
  expect(styles.statusHeadline.color).toBe(Colors.textPrimary);
});
