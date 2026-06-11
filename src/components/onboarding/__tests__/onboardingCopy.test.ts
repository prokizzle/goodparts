import {
  TOTAL_ONBOARDING_STEPS,
  STEP_COPY,
  copyForStep,
  skipOrDoneLabel,
  HOW_IT_WORKS_STEPS,
  PERMISSION_ITEMS,
  FIRST_PART_OPTIONS,
  FIRST_PART_FALLBACK_DOT,
} from '../onboardingCopy';

describe('TOTAL_ONBOARDING_STEPS', () => {
  it('is 5', () => {
    expect(TOTAL_ONBOARDING_STEPS).toBe(5);
  });
});

describe('STEP_COPY', () => {
  it('has an entry for every step', () => {
    expect(STEP_COPY).toHaveLength(TOTAL_ONBOARDING_STEPS);
  });

  it('step 0 is the welcome step with Begin CTA', () => {
    expect(STEP_COPY[0].ctaLabel).toBe('Begin');
    expect(STEP_COPY[0].eyebrow).toBe('GOODPARTS');
  });

  it('step 4 is the first-part step with Meet them CTA', () => {
    expect(STEP_COPY[4].ctaLabel).toBe('Meet them');
    expect(STEP_COPY[4].eyebrow).toBe('04 · FIRST PART');
  });

  it('intermediate steps have Continue CTA', () => {
    for (let i = 1; i <= 3; i++) {
      expect(STEP_COPY[i].ctaLabel).toBe('Continue');
    }
  });
});

describe('copyForStep', () => {
  it('returns the copy for a valid step index', () => {
    const copy = copyForStep(0);
    expect(copy).toBeDefined();
    expect(copy?.ctaLabel).toBe('Begin');
  });

  it('returns copy for last step', () => {
    const copy = copyForStep(4);
    expect(copy?.ctaLabel).toBe('Meet them');
  });

  it('returns undefined for an out-of-range index', () => {
    expect(copyForStep(-1)).toBeUndefined();
    expect(copyForStep(5)).toBeUndefined();
  });
});

describe('skipOrDoneLabel', () => {
  it('returns Done on the last step', () => {
    expect(skipOrDoneLabel(4, 5)).toBe('Done');
  });

  it('returns Skip on earlier steps', () => {
    expect(skipOrDoneLabel(0, 5)).toBe('Skip');
    expect(skipOrDoneLabel(3, 5)).toBe('Skip');
  });
});

describe('HOW_IT_WORKS_STEPS', () => {
  it('has 4 steps', () => {
    expect(HOW_IT_WORKS_STEPS).toHaveLength(4);
  });

  it('first step is Record', () => {
    expect(HOW_IT_WORKS_STEPS[0].title).toBe('Record');
  });
});

describe('PERMISSION_ITEMS', () => {
  it('has 3 items', () => {
    expect(PERMISSION_ITEMS).toHaveLength(3);
  });

  it('microphone is required', () => {
    expect(PERMISSION_ITEMS[0].required).toBe(true);
  });

  it('notifications and Face ID are optional', () => {
    expect(PERMISSION_ITEMS[1].required).toBe(false);
    expect(PERMISSION_ITEMS[2].required).toBe(false);
  });
});

describe('FIRST_PART_OPTIONS', () => {
  it('has 5 options', () => {
    expect(FIRST_PART_OPTIONS).toHaveLength(5);
  });

  it('last option has no role', () => {
    const last = FIRST_PART_OPTIONS[FIRST_PART_OPTIONS.length - 1];
    expect(last.role).toBe('');
  });

  it('last option uses the fallback dot color', () => {
    const last = FIRST_PART_OPTIONS[FIRST_PART_OPTIONS.length - 1];
    expect(last.dot).toBe(FIRST_PART_FALLBACK_DOT);
  });
});

describe('FIRST_PART_FALLBACK_DOT', () => {
  it('is a non-empty hex string', () => {
    expect(FIRST_PART_FALLBACK_DOT).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});
