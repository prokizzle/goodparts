import { Colors, ColorsDark } from '../../design-tokens/colors';
import { HitTarget } from '../../design-tokens/spacing';
import { makeTypography } from '../../design-tokens/typography';
import { makeStyles } from '../ContentMenu.styles';

it('exports a styles object with expected keys', () => {
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.trigger).toBeDefined();
  expect(styles.backdrop).toBeDefined();
  expect(styles.sheet).toBeDefined();
  expect(styles.row).toBeDefined();
  expect(styles.rowBadge).toBeDefined();
  expect(styles.shareRow).toBeDefined();
});

it('gives the trigger and every row a full-size tap target', () => {
  // The trigger is three small dots and the rows are single lines of text — both are
  // easy to under-size, and both are the only way to reach this feature.
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.trigger.width).toBe(HitTarget);
  expect(styles.trigger.height).toBe(HitTarget);
  expect(styles.row.minHeight).toBe(HitTarget);
});

it('keeps the sheet from covering the screen it is a menu over', () => {
  expect(makeStyles(Colors, makeTypography(Colors)).sheet.maxHeight).toBe('50%');
});

it('exposes the sheet padding the component adds the safe-area inset to', () => {
  // The sheet is anchored to the screen edge, so the component adds insets.bottom on
  // top of this at render — otherwise the last row lands inside the home indicator.
  // Reading it back requires the value to stay a plain number.
  expect(typeof makeStyles(Colors, makeTypography(Colors)).sheet.paddingVertical).toBe('number');
});

it('builds against the dark palette too', () => {
  // Colors are consumed via useTheme, so a token that exists only in the light palette
  // would throw here rather than on someone's device at night.
  expect(() => makeStyles(ColorsDark, makeTypography(ColorsDark))).not.toThrow();
  // GOO-442: the sheet is a modal panel, so it takes the shared overlay fill
  // (which in dark aliases the ramp's `surface` step — same bytes, named duty).
  expect(makeStyles(ColorsDark, makeTypography(ColorsDark)).sheet.backgroundColor).toBe(ColorsDark.surfaceOverlay);
});

it('the backdrop is the shared scrim token, not a hardcoded black (GOO-442)', () => {
  expect(makeStyles(Colors, makeTypography(Colors)).backdrop.backgroundColor).toBe(Colors.scrim);
  expect(makeStyles(ColorsDark, makeTypography(ColorsDark)).backdrop.backgroundColor).toBe(ColorsDark.scrim);
});

it('builds its text styles from the themed variants it is given (GOO-435)', () => {
  // ContentMenu.tsx passes `type` from useTheme(), so scale and palette both
  // arrive from the provider; the styles must consume them rather than rebuild.
  const styles = makeStyles(Colors, makeTypography(Colors));
  const type = makeTypography(Colors);
  expect(styles.rowLabel.fontFamily).toBe(type.body.fontFamily);
  expect(styles.rowLabel.fontSize).toBe(type.body.fontSize);
  expect(styles.triggerGlyph.fontFamily).toBe(type.headline.fontFamily);
  // The glyph's optical-centre nudge tracks the variant's fontSize.
  expect(styles.triggerGlyph.lineHeight).toBe(type.headline.fontSize);
});

it('scales text styles when the caller passes a scaled type', () => {
  const scaled = makeTypography(Colors, 1.3);
  const styles = makeStyles(Colors, scaled);
  expect(styles.rowLabel.fontSize).toBeCloseTo(17 * 1.3);
  expect(styles.rowBadge.fontSize).toBeCloseTo(12 * 1.3);
  expect(styles.triggerGlyph.lineHeight).toBeCloseTo(17 * 1.3);
});

it('keeps the explicit color overrides on every text style (GOO-435)', () => {
  // The variants now carry role colors, but these call-site overrides are
  // deliberate and must survive the migration.
  const styles = makeStyles(Colors, makeTypography(Colors));
  expect(styles.triggerGlyph.color).toBe(Colors.textSecondary);
  expect(styles.rowLabel.color).toBe(Colors.textPrimary);
  expect(styles.rowBadge.color).toBe(Colors.textMuted);
  expect(styles.shareLabel.color).toBe(Colors.primary);
});

it('lets the sheet hug its rows instead of filling the 50% cap (GOO-1008)', () => {
  for (const colors of [Colors, ColorsDark]) {
    const styles = makeStyles(colors, makeTypography(colors));
    expect(styles.scroll.flexGrow).toBe(0);
    expect(styles.sheet.maxHeight).toBe('50%');
  }
});

it('inks a destructive action in the error colour, in both palettes (GOO-1040)', () => {
  expect(makeStyles(Colors, makeTypography(Colors)).rowLabelDestructive.color).toBe(Colors.errorText);
  expect(makeStyles(ColorsDark, makeTypography(ColorsDark)).rowLabelDestructive.color).toBe(ColorsDark.errorText);
});
