/** Pure copy constants for the onboarding flow. No React dependency. */
import { Platform } from 'react-native';

import type { GoodPartsIconName } from '../iconGlyphs';

/**
 * The onboarding steps in order (GOO-1102). The two consent cards come right after Welcome, so no
 * route through onboarding passes them by: Skip appears only after them (canSkip). Each key is also
 * the closed `step` value of the onboarding PostHog events, never anything the person entered.
 */
export const ONBOARDING_STEP_KEYS = [
  'welcome',
  'collection_consent',
  'analytics_consent',
  'ifs_intro',
  'how_it_works',
  'permissions',
  'first_part',
  'focus',
  'first_recording',
] as const;

export type OnboardingStepKey = (typeof ONBOARDING_STEP_KEYS)[number];

export const TOTAL_ONBOARDING_STEPS = ONBOARDING_STEP_KEYS.length;

/** The index of a step in the flow. */
export function stepIndexOf(key: OnboardingStepKey): number {
  return ONBOARDING_STEP_KEYS.indexOf(key);
}

export interface OnboardingStepCopy {
  eyebrow: string;
  headline: string;
  subCopy: string;
  ctaLabel: string;
}

export interface HowItWorksStep {
  icon: GoodPartsIconName;
  title: string;
  desc: string;
}

export interface PermissionItem {
  icon: GoodPartsIconName;
  title: string;
  desc: string;
  required: boolean;
}

export interface FirstPartOption {
  name: string;
  role: string;
  /** Color hex for the role dot. Empty string means no dot. */
  dot: string;
}

/** Step copy, in ONBOARDING_STEP_KEYS order. The two consent cards (GOO-1102) render the signed
 *  disclosures themselves (OnboardingCollectionConsent, OnboardingAnalyticsConsent): their entries
 *  supply only the eyebrow and the line under the disclosure; their headline is the disclosure's
 *  own title and their answers are Allow and Not now. They replaced the one card of two toggles
 *  (GOO-918) that came after How it works. */
export const STEP_COPY: readonly OnboardingStepCopy[] = [
  { eyebrow: 'GOODPARTS', headline: 'You are many parts.', subCopy: 'A quiet place to listen to them. Speak freely, on your terms.', ctaLabel: 'Begin' },
  { eyebrow: 'YOUR CHOICE \u00b7 1 OF 2', headline: '', subCopy: 'Transcribing, storing and reflecting on your entries depend on this. You can change it any time in Settings \u203a Privacy & data.', ctaLabel: 'Continue' },
  { eyebrow: 'YOUR CHOICE \u00b7 2 OF 2', headline: '', subCopy: '', ctaLabel: 'Continue' },
  { eyebrow: 'WHAT IS IFS?', headline: 'There are no bad parts.', subCopy: 'Internal Family Systems sees every voice inside you as having a purpose. Managers keep you organized. Exiles hold old pain. Firefighters react fast to protect you. And Self can lead them all.', ctaLabel: 'Continue' },
  { eyebrow: 'HOW IT WORKS', headline: 'Speak, then listen.', subCopy: '', ctaLabel: 'Continue' },
  { eyebrow: 'A FEW YESES', headline: "We'll need your mic.", subCopy: 'Everything else is optional. You can change these any time in Settings.', ctaLabel: 'Continue' },
  { eyebrow: 'FIRST PART', headline: 'Who shows up for you most often?', subCopy: 'You can rename them later.', ctaLabel: 'Meet them' },
  { eyebrow: 'YOUR FOCUS', headline: 'What brought you here?', subCopy: 'This tunes your very first prompts. You can explore anything later.', ctaLabel: 'Continue' },
  { eyebrow: 'YOUR FIRST REFLECTION', headline: 'Start with one question.', subCopy: "We'll start with the question you picked. Talk in your own words; there is no right length or answer.", ctaLabel: 'Start with this question' },
];

/** The copy of a step, by key. */
export function stepCopyFor(key: OnboardingStepKey): OnboardingStepCopy {
  return STEP_COPY[stepIndexOf(key)];
}

export const HOW_IT_WORKS_STEPS: readonly HowItWorksStep[] = [
  { icon: 'mic', title: 'Record', desc: 'Talk freely, for a minute or half an hour.' },
  { icon: 'pencil', title: 'Transcribe', desc: 'We turn your voice into text. We never use it to train AI.' },
  { icon: 'sparkles', title: 'Reflect', desc: 'AI gently names the parts it hears.' },
  { icon: 'book', title: 'Return', desc: 'Revisit them. Get to know them over time.' },
];

/**
 * The permission rows, by platform. Only the lock row differs — "Face ID" on iOS,
 * "Biometric lock" on Android, which has no Face ID (GOO-497). Pure: pass `Platform.OS`;
 * `PERMISSION_ITEMS` below is the running platform's list for existing callers.
 */
export function permissionItems(os: string): readonly PermissionItem[] {
  return [
    { icon: 'mic', title: 'Microphone', desc: 'To record your entries', required: true },
    {
      icon: 'bell',
      title: 'Notifications',
      // States the real schedule, because granting this now actually arms one.
      // Deliberately a literal: this module is pure copy and importing the
      // reminder service would pull AsyncStorage into every consumer of it. The
      // promise is pinned to DEFAULT_REMINDERS by a test instead — see
      // onboardingStepCopy.test.ts, which fails if the default schedule moves.
      // "around", not "at": Android 12+ delivers these with inexact alarms (this
      // app category must not request SCHEDULE_EXACT_ALARM), so under Doze a
      // reminder can land minutes late; iOS can defer for Focus too.
      desc: 'A quiet check-in around 7:30am on weekdays. Change it in Settings.',
      required: false,
    },
    {
      icon: 'lock',
      title: os === 'android' ? 'Biometric lock' : 'Face ID',
      desc: 'Keep your entries private',
      required: false,
    },
  ];
}

export const PERMISSION_ITEMS: readonly PermissionItem[] = permissionItems(Platform.OS);

/**
 * The accent color for the app, used as a fallback dot color in the first-part
 * options list. Kept here as a constant so the module stays free of design-token
 * imports (callers supply it if needed, or import directly from design-tokens).
 */
export const FIRST_PART_FALLBACK_DOT = '#c4956a';

export const FIRST_PART_OPTIONS: readonly FirstPartOption[] = [
  { name: 'Inner Critic', role: 'Manager', dot: '#5c6b5a' },
  { name: 'The Perfectionist', role: 'Manager', dot: '#5c6b5a' },
  { name: 'The People-Pleaser', role: 'Firefighter', dot: '#c4956a' },
  { name: 'The Withdrawer', role: 'Exile', dot: '#8b6b5a' },
  { name: 'Someone else', role: '', dot: FIRST_PART_FALLBACK_DOT },
];
