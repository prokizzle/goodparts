import React from 'react';
import { OnboardingChoice, type OnboardingChoiceOption } from './OnboardingChoice';
import { STEP_COPY, FIRST_PART_OPTIONS } from './onboardingCopy';

interface OnboardingFirstPartProps {
  /**
   * The chosen archetype label used to SEED first prompts (e.g. "Inner Critic"),
   * or null for the "Someone else" catch-all. This is a transient prompt seed
   * ONLY — it never becomes a real IFS part.
   */
  onComplete: (firstPart: string | null) => void;
}

const copy = STEP_COPY[5];

// The "Someone else" option has no role, so it renders without a dot and seeds no
// specific archetype.
const options: readonly OnboardingChoiceOption[] = FIRST_PART_OPTIONS.map((p) => ({
  label: p.name,
  dot: p.role ? p.dot : undefined,
}));

export function OnboardingFirstPart({ onComplete }: OnboardingFirstPartProps) {
  return (
    <OnboardingChoice
      eyebrow={copy.eyebrow}
      headline={copy.headline}
      subCopy={copy.subCopy}
      ctaLabel={copy.ctaLabel}
      options={options}
      onSelect={(i) => {
        const opt = FIRST_PART_OPTIONS[i];
        onComplete(opt.role ? opt.name : null);
      }}
    />
  );
}
