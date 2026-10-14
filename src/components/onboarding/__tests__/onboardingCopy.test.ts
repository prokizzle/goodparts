import { Platform } from 'react-native';
import {
  ONBOARDING_STEP_KEYS,
  TOTAL_ONBOARDING_STEPS,
  STEP_COPY,
  stepCopyFor,
  stepIndexOf,
  copyForStep,
  skipOrDoneLabel,
  HOW_IT_WORKS_STEPS,
  PERMISSION_ITEMS,
  permissionItems,
  FIRST_PART_OPTIONS,
  FIRST_PART_FALLBACK_DOT,
  FOCUS_OPTIONS,
} from '../onboardingCopy';

describe('ONBOARDING_STEP_KEYS', () => {
  it('has nine steps, with both consent cards right after Welcome (GOO-1102)', () => {
    expect(TOTAL_ONBOARDING_STEPS).toBe(9);
    expect(ONBOARDING_STEP_KEYS.slice(0, 3)).toEqual(['welcome', 'collection_consent', 'analytics_consent']);
    expect(stepIndexOf('collection_consent')).toBe(1);
    expect(stepIndexOf('analytics_consent')).toBe(2);
    expect(stepIndexOf('first_recording')).toBe(TOTAL_ONBOARDING_STEPS - 1);
  });
});

describe('STEP_COPY', () => {
  it('has an entry for every step', () => {
    expect(STEP_COPY).toHaveLength(TOTAL_ONBOARDING_STEPS);
  });

  it('welcome is first, with Begin CTA', () => {
    expect(stepCopyFor('welcome').ctaLabel).toBe('Begin');
    expect(stepCopyFor('welcome').eyebrow).toBe('GOODPARTS');
  });

  // GOO-1102: two cards, each asking one consent; their headline is the disclosure's own title.
  it('numbers the two consent cards, and gives them no headline of their own', () => {
    expect(stepCopyFor('collection_consent').eyebrow).toBe('YOUR CHOICE \u00b7 1 OF 2');
    expect(stepCopyFor('analytics_consent').eyebrow).toBe('YOUR CHOICE \u00b7 2 OF 2');
    expect(stepCopyFor('collection_consent').headline).toBe('');
    expect(stepCopyFor('analytics_consent').headline).toBe('');
    expect(STEP_COPY.map((c) => c.eyebrow)).not.toContain('USAGE ANALYTICS');
    expect(STEP_COPY.map((c) => c.eyebrow)).not.toContain('YOUR WORDS');
  });

  it('says what the cloud card is for and where to change it, without leaning on an answer', () => {
    const line = stepCopyFor('collection_consent').subCopy;
    expect(line).toMatch(/Settings \u203a Privacy & data/);
    expect(line).not.toMatch(/recommend|best|most people|Allow/i);
  });

  it('the permissions step follows How it works', () => {
    expect(stepIndexOf('permissions')).toBe(stepIndexOf('how_it_works') + 1);
    expect(stepCopyFor('permissions').eyebrow).toBe('A FEW YESES');
  });

  it('the first-part step has Meet them CTA', () => {
    expect(stepCopyFor('first_part').ctaLabel).toBe('Meet them');
    expect(stepCopyFor('first_part').eyebrow).toBe('FIRST PART');
  });

  it('the focus step', () => {
    expect(stepCopyFor('focus').headline).toBe('What brought you here?');
    expect(stepCopyFor('focus').eyebrow).toBe('YOUR FOCUS');
  });

  it('the last step introduces the first recording', () => {
    expect(stepCopyFor('first_recording').eyebrow).toBe('YOUR FIRST REFLECTION');
    expect(stepCopyFor('first_recording').ctaLabel).toBe('Start with this question');
  });

  it('steps between Welcome and the first part have Continue CTA', () => {
    for (let i = 1; i < stepIndexOf('first_part'); i++) {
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
    const copy = copyForStep(TOTAL_ONBOARDING_STEPS - 1);
    expect(copy?.ctaLabel).toBe('Start with this question');
  });

  it('returns undefined for an out-of-range index', () => {
    expect(copyForStep(-1)).toBeUndefined();
    expect(copyForStep(TOTAL_ONBOARDING_STEPS)).toBeUndefined();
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
