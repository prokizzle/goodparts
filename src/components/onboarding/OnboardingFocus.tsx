import React from 'react';
import { OnboardingChoice, type OnboardingChoiceOption } from './OnboardingChoice';
import { STEP_COPY, FOCUS_OPTIONS, type FocusKey } from './onboardingCopy';

interface OnboardingFocusProps {
  /** The chosen focus key, used to seed the very first journaling prompts. */
  onComplete: (focus: FocusKey) => void;
}

const copy = STEP_COPY[6];

const options: readonly OnboardingChoiceOption[] = FOCUS_OPTIONS.map((o) => ({ label: o.label }));

export function OnboardingFocus({ onComplete }: OnboardingFocusProps) {
  return (
    <OnboardingChoice
      eyebrow={copy.eyebrow}
      headline={copy.headline}
      subCopy={copy.subCopy}
      ctaLabel={copy.ctaLabel}
      options={options}
      onSelect={(i) => onComplete(FOCUS_OPTIONS[i].key)}
    />
  );
}
