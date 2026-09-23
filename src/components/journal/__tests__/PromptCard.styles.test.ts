import { Colors, ColorsDark } from '../../../design-tokens/colors';
import { HitTarget } from '../../../design-tokens/spacing';
import { makeTypography } from '../../../design-tokens/typography';
import { RECORD_BUTTON_HEIGHT, RECORD_HIT_SLOP, makeStyles, recordPillFill } from '../promptCards/PromptCard.styles';

const styles = makeStyles(Colors, makeTypography(Colors));

/** The height the menu's wrapper takes in the row: the trigger plus its (negative) margins. */
const menuSlotHeight = () => HitTarget + Number(styles.menu.marginTop) + Number(styles.menu.marginBottom);

it('makes the card body, headline and provenance, a full-size tap target', () => {
  expect(styles.body.minHeight).toBeGreaterThanOrEqual(HitTarget);
});

// A server card's ••• trigger is HitTarget tall and sits in the body's row. When its wrapper
// took more height than the body, a server card's provenance and Record sat lower than a local
// card's with the same one-line headline.
it('lets the menu add no height to the row it shares with the body', () => {
  expect(menuSlotHeight()).toBeLessThanOrEqual(Number(styles.body.minHeight));
});

it('still lifts the menu so its glyph centres on the headline’s first line', () => {
  const glyphCentre = Number(styles.menu.marginTop) + HitTarget / 2;
  expect(glyphCentre).toBeCloseTo(Number(styles.headline.lineHeight) / 2);
});

it('draws Record compact and reaches HitTarget through its hit slop', () => {
  expect(RECORD_BUTTON_HEIGHT + RECORD_HIT_SLOP.top + RECORD_HIT_SLOP.bottom).toBeGreaterThanOrEqual(HitTarget);
});

// The prompt screen's full-width Record wears the same fill, so the two read as one control.
it('fills Record with the accent at 14% alpha (0x24)', () => {
  expect(recordPillFill(Colors.accent)).toBe(`${Colors.accent}24`);
  expect(styles.recordButton.backgroundColor).toBe(recordPillFill(Colors.accent));
});

it('builds against the dark palette too', () => {
  expect(() => makeStyles(ColorsDark, makeTypography(ColorsDark))).not.toThrow();
});
