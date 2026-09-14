import { makeStyles } from '../JobStatusCard.styles';
import { Colors, ColorsDark } from '../../../design-tokens/colors';
import { Shadow } from '../../../design-tokens/spacing';
import { makeTypography } from '../../../design-tokens/typography';

it('exports a styles object with expected keys', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.statusCard).toBeDefined();
  expect(styles.overallTrack).toBeDefined();
});

it('takes the serif family from the themed title3 variant (GOO-435)', () => {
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

it('uses the shared warm card shadow rather than an inline one', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.statusCard).toMatchObject(Shadow.cardWarm);
});

it('renders the progress track in the theme hairline, in both palettes', () => {
  expect(makeStyles(Colors, makeTypography(Colors)).overallTrack.backgroundColor).toBe(Colors.hairline);
  expect(makeStyles(ColorsDark, makeTypography(ColorsDark)).overallTrack.backgroundColor).toBe(ColorsDark.hairline);
});

it('sets tabular figures on the ticking percentage and elapsed time', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.statusPct.fontVariant).toEqual(['tabular-nums']);
  expect(styles.elapsedValue.fontVariant).toEqual(['tabular-nums']);
});
