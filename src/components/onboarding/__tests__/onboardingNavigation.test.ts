import {
  nextStep,
  prevStep,
  isLastStep,
  shouldComplete,
  canGoBack,
  dotCount,
  activeDotIndex,
} from '../onboardingNavigation';

describe('nextStep', () => {
  it('increments the step', () => {
    expect(nextStep(0)).toBe(1);
    expect(nextStep(3)).toBe(4);
  });

  it('clamps to the last step', () => {
    expect(nextStep(4, 5)).toBe(4);
    expect(nextStep(4)).toBe(4);
  });

  it('accepts a custom total', () => {
    expect(nextStep(2, 4)).toBe(3);
    expect(nextStep(3, 4)).toBe(3);
  });
});

describe('prevStep', () => {
  it('decrements the step', () => {
    expect(prevStep(3)).toBe(2);
    expect(prevStep(1)).toBe(0);
  });

  it('clamps to zero', () => {
    expect(prevStep(0)).toBe(0);
  });
});

describe('isLastStep', () => {
  it('returns true on the last step', () => {
    expect(isLastStep(4, 5)).toBe(true);
    expect(isLastStep(4)).toBe(true);
  });

  it('returns false on earlier steps', () => {
    expect(isLastStep(0)).toBe(false);
    expect(isLastStep(3)).toBe(false);
  });
});

describe('shouldComplete', () => {
  it('returns true at or beyond the last step', () => {
    expect(shouldComplete(4, 5)).toBe(true);
    expect(shouldComplete(5, 5)).toBe(true);
  });

  it('returns false before the last step', () => {
    expect(shouldComplete(3, 5)).toBe(false);
    expect(shouldComplete(0, 5)).toBe(false);
  });

  it('uses TOTAL_ONBOARDING_STEPS as default total', () => {
    // step 4 of 5 — last step, should complete
    expect(shouldComplete(4)).toBe(true);
    // step 3 of 5 — not last
    expect(shouldComplete(3)).toBe(false);
  });
});

describe('canGoBack', () => {
  it('returns false on step 0', () => {
    expect(canGoBack(0)).toBe(false);
  });

  it('returns true on steps > 0', () => {
    expect(canGoBack(1)).toBe(true);
    expect(canGoBack(4)).toBe(true);
  });
});

describe('dotCount', () => {
  it('returns total - 1', () => {
    expect(dotCount(5)).toBe(4);
    expect(dotCount(3)).toBe(2);
  });

  it('uses TOTAL_ONBOARDING_STEPS as default', () => {
    expect(dotCount()).toBe(4);
  });
});

describe('activeDotIndex', () => {
  it('returns step - 1', () => {
    expect(activeDotIndex(1)).toBe(0);
    expect(activeDotIndex(4)).toBe(3);
  });

  it('returns -1 for step 0 (no dot active on welcome)', () => {
    expect(activeDotIndex(0)).toBe(-1);
  });
});
