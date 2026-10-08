import { Colors } from '../../../design-tokens/colors';
import { HitTarget } from '../../../design-tokens/spacing';
import { ANALYTICS_CHOICE_MIN_HEIGHT, makeAnalyticsConsentStyles } from '../analyticsConsentStyles';

describe('makeAnalyticsConsentStyles', () => {
  const styles = makeAnalyticsConsentStyles(Colors);

  it('gives the choice buttons a height floor, never a fixed height, so large text grows them', () => {
    expect(styles.choice.minHeight).toBe(ANALYTICS_CHOICE_MIN_HEIGHT);
    expect(styles.choice).not.toHaveProperty('height');
    expect(ANALYTICS_CHOICE_MIN_HEIGHT).toBeGreaterThanOrEqual(HitTarget);
  });

  it('draws a choice as an outlined button in the brand colour, the same for either answer', () => {
    expect(styles.choice.borderColor).toBe(Colors.primary);
    expect(styles.choiceText.color).toBe(Colors.primary);
  });

  it('keeps the policy link a full-size touch target', () => {
    expect(styles.link.minHeight).toBe(HitTarget);
  });
});
