import { Colors, ColorsDark } from '../../design-tokens/colors';
import { HitTarget } from '../../design-tokens/spacing';
import { makeStyles } from '../ContentMenu.styles';

it('exports a styles object with expected keys', () => {
  const styles = makeStyles(Colors);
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
  const styles = makeStyles(Colors);
  expect(styles.trigger.width).toBe(HitTarget);
  expect(styles.trigger.height).toBe(HitTarget);
  expect(styles.row.minHeight).toBe(HitTarget);
});

it('keeps the sheet from covering the screen it is a menu over', () => {
  expect(makeStyles(Colors).sheet.maxHeight).toBe('50%');
});

it('exposes the sheet padding the component adds the safe-area inset to', () => {
  // The sheet is anchored to the screen edge, so the component adds insets.bottom on
  // top of this at render — otherwise the last row lands inside the home indicator.
  // Reading it back requires the value to stay a plain number.
  expect(typeof makeStyles(Colors).sheet.paddingVertical).toBe('number');
});

it('builds against the dark palette too', () => {
  // Colors are consumed via useTheme, so a token that exists only in the light palette
  // would throw here rather than on someone's device at night.
  expect(() => makeStyles(ColorsDark)).not.toThrow();
  expect(makeStyles(ColorsDark).sheet.backgroundColor).toBe(ColorsDark.surface);
});
