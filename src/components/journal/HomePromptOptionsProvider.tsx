import type { ReactNode } from 'react';
import { HomePromptOptionsContext, useHomePromptOptionsSource } from '../../hooks/useHomePromptOptions';

/**
 * Builds the home tab's prompt options exactly ONCE for the whole app and shares them, the way
 * PipelineJobsProvider shares the pipeline jobs. Home and the prompt detail screen used to build
 * their own, each with its own onboarding read and its own clock, so a card could open a
 * different question from the one it showed: before the seed read settled, during the first
 * load, or across local midnight. Mounted in the root layout, around the whole stack, because
 * `prompt` is a root-level screen and a provider inside `(tabs)` would not reach it.
 */
export function HomePromptOptionsProvider({ children }: { children: ReactNode }) {
  const value = useHomePromptOptionsSource();
  return <HomePromptOptionsContext.Provider value={value}>{children}</HomePromptOptionsContext.Provider>;
}
