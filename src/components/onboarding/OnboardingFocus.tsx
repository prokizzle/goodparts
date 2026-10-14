import React from 'react';
import { OnboardingChoice, type OnboardingChoiceOption } from './OnboardingChoice';
import { stepCopyFor, FOCUS_OPTIONS, type FocusKey } from './onboardingCopy';

interface OnboardingFocusProps {
  /** The chosen focus key, used to seed the very first journaling prompts. */
  onSelect: (focus: FocusKey) => void;
}

const copy = stepCopyFor('focus');

const options: readonly OnboardingChoiceOption[] = FOCUS_OPTIONS.map((o) => ({ label: o.label }));

export function OnboardingFocus({ onSelect }: OnboardingFocusProps) {
  return (
    <OnboardingChoice
      eyebrow={copy.eyebrow}
      headline={copy.headline}
      subCopy={copy.subCopy}
      ctaLabel={copy.ctaLabel}
      options={options}
      onSelect={(i) => onSelect(FOCUS_OPTIONS[i].key)}
    />
  );
}
