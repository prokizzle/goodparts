/**
 * Copy and targets for the crisis resources card (GOO-649).
 *
 * US-first with a worldwide fallback rather than locale-aware: detecting the locale needs
 * expo-localization, a native module that would move the Expo fingerprint and cut OTA
 * updates to every shipped build. The copy never repeats the user's words or names what
 * matched, and stays inside the product's stance: a wellness tool, not therapy.
 */

export interface CrisisResourceAction {
  readonly key: 'call' | 'text' | 'helpline';
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly url: string;
}

const crisisCall: CrisisResourceAction = {
  key: 'call',
  label: 'Call 988',
  accessibilityLabel: 'Call 988, the Suicide and Crisis Lifeline',
  url: 'tel:988',
};

const crisisText: CrisisResourceAction = {
  key: 'text',
  label: 'Text 988',
  accessibilityLabel: 'Text 988, the Suicide and Crisis Lifeline',
  url: 'sms:988',
};

const crisisHelpline: CrisisResourceAction = {
  key: 'helpline',
  label: 'Helplines outside the US',
  accessibilityLabel: 'Find a crisis helpline outside the US',
  url: 'https://findahelpline.com',
};

export const CRISIS_RESOURCES = Object.freeze({
  heading: 'If you need someone now',
  body:
    'Some of what you said sounds really heavy. You don’t have to carry it alone. ' +
    'If you’re thinking about ending your life or hurting yourself, you can reach someone now.',
  fallback: 'Couldn’t open that. Call or text 988, or visit findahelpline.com.',
  actions: Object.freeze([Object.freeze(crisisCall), Object.freeze(crisisText), Object.freeze(crisisHelpline)]),
});
