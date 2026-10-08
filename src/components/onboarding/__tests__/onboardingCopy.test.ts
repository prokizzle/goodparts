import { Platform } from 'react-native';
import {
  TOTAL_ONBOARDING_STEPS,
  STEP_COPY,
  copyForStep,
  skipOrDoneLabel,
  HOW_IT_WORKS_STEPS,
  PERMISSION_ITEMS,
  permissionItems,
  FIRST_PART_OPTIONS,
  FIRST_PART_FALLBACK_DOT,
  FOCUS_OPTIONS,
} from '../onboardingCopy';

describe('TOTAL_ONBOARDING_STEPS', () => {
  it('is 8', () => {
    expect(TOTAL_ONBOARDING_STEPS).toBe(8);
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

  // GOO-918: one consent card replaces the transcription step and the analytics step (GOO-969).
  // Its secondary answer is Continue; "Allow both" is the card's own primary button.
  it('step 3 is the consent card, before permissions', () => {
    expect(STEP_COPY[3].eyebrow).toBe('YOUR CHOICE');
    expect(STEP_COPY[3].ctaLabel).toBe('Continue');
    expect(STEP_COPY[4].eyebrow).toBe('A FEW YESES');
    expect(STEP_COPY.map((c) => c.eyebrow)).not.toContain('USAGE ANALYTICS');
    expect(STEP_COPY.map((c) => c.eyebrow)).not.toContain('YOUR WORDS');
  });

  it('says both answers start off and where to change them', () => {
    expect(STEP_COPY[3].subCopy).toMatch(/Both start off/);
    expect(STEP_COPY[3].subCopy).toMatch(/Settings \u203a Privacy & data/);
  });

  it('step 5 is the first-part step with Meet them CTA', () => {
    expect(STEP_COPY[5].ctaLabel).toBe('Meet them');
    expect(STEP_COPY[5].eyebrow).toBe('FIRST PART');
  });

  it('step 6 is the focus step', () => {
    expect(STEP_COPY[6].headline).toBe('What brought you here?');
    expect(STEP_COPY[6].eyebrow).toBe('YOUR FOCUS');
  });

  it('step 7 introduces the first recording', () => {
    expect(STEP_COPY[7].eyebrow).toBe('YOUR FIRST REFLECTION');
    expect(STEP_COPY[7].ctaLabel).toBe('Start with this question');
  });

  it('intermediate steps have Continue CTA', () => {
    for (let i = 1; i <= 4; i++) {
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
    const copy = copyForStep(7);
    expect(copy?.ctaLabel).toBe('Start with this question');
  });

  it('returns undefined for an out-of-range index', () => {
    expect(copyForStep(-1)).toBeUndefined();
    expect(copyForStep(8)).toBeUndefined();
  });
});

describe('skipOrDoneLabel', () => {
  it('returns Done on the last step', () => {
    expect(skipOrDoneLabel(7, 8)).toBe('Done');
  });

  it('returns Skip on earlier steps', () => {
    expect(skipOrDoneLabel(0, 7)).toBe('Skip');
    expect(skipOrDoneLabel(5, 7)).toBe('Skip');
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

  it('notifications and the app lock are optional', () => {
    expect(PERMISSION_ITEMS[1].required).toBe(false);
    expect(PERMISSION_ITEMS[2].required).toBe(false);
  });

  // GOO-497: the lock row is the only platform-dependent item — "Face ID" on iOS,
  // "Biometric lock" on Android. Everything else is identical on both.
  it('names the lock row in the platform\'s own words', () => {
    expect(permissionItems('ios')[2].title).toBe('Face ID');
    expect(permissionItems('android')[2].title).toBe('Biometric lock');
    expect(permissionItems('android').map((p) => p.icon)).toEqual(permissionItems('ios').map((p) => p.icon));
    expect(PERMISSION_ITEMS).toEqual(permissionItems(Platform.OS));
  });

  // Android 12+ schedules expo-notifications reminders with inexact alarms (this app
  // category must not request SCHEDULE_EXACT_ALARM), so under Doze a reminder can land
  // minutes late. The copy must not promise the minute.
  it('does not promise exact reminder delivery', () => {
    for (const os of ['ios', 'android']) {
      expect(permissionItems(os)[1].desc).toMatch(/around 7:30am/);
    }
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

describe('FOCUS_OPTIONS (re-exported from promptGenerator)', () => {
  it('exposes a key + label for every focus choice', () => {
    expect(FOCUS_OPTIONS.length).toBeGreaterThan(0);
    for (const opt of FOCUS_OPTIONS) {
      expect(typeof opt.key).toBe('string');
      expect(opt.label.length).toBeGreaterThan(0);
    }
  });

  it('includes the stress focus', () => {
    expect(FOCUS_OPTIONS.some((o) => o.key === 'stress')).toBe(true);
  });
});
