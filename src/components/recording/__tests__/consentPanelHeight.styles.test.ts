import { Colors, ColorsDark } from '../../../design-tokens/colors';
import { makeSheetStyles } from '../../part/DepthConsentSheet.styles';
import { makeStyles } from '../TranscriptionConsentModal.styles';

// GOO-1008: both consent panels are a ScrollView card capped at maxHeight 90%. A ScrollView
// defaults to flexGrow 1, which stretched the card to that cap with empty space below the
// buttons. flexGrow 0 makes the card hug its content; the cap still applies, and it scrolls past it.
describe.each([
  ['TranscriptionConsentModal', makeStyles],
  ['DepthConsentSheet', makeSheetStyles],
])('%s panel height', (_name, make) => {
  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ])('hugs its content in %s and still caps at 90%%', (_mode, colors) => {
    const styles = make(colors as typeof Colors);
    expect(styles.card.flexGrow).toBe(0);
    expect(styles.card.maxHeight).toBe('90%');
    expect(styles.cardContent).not.toHaveProperty('flexGrow');
  });
});
