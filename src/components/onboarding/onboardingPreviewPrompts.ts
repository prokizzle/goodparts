import { localDayNumber } from '../../utils/localDay';
import { generatePrompts, pickPrompt, type PromptSeed } from '../journal/promptGenerator';

const STARTER_PROMPT_COUNT = 3;

/** A starter question: its generated-prompt id, which Home's daily pick can be pinned to (GOO-1109). */
export interface StarterQuestion {
  id: string;
  text: string;
}

/** Today's exact daily question first, followed by two more questions from the starter pool. */
export function onboardingPreviewPrompts(seed: PromptSeed, nowMs: number = Date.now()): StarterQuestion[] {
  const prompts = generatePrompts([], [], seed);
  // generatePrompts always includes GENERAL_PROMPTS, so this pool is never empty.
  const daily = pickPrompt(prompts, localDayNumber(nowMs))!;
  return [daily, ...prompts.filter((prompt) => prompt.id !== daily.id)]
    .slice(0, STARTER_PROMPT_COUNT)
    .map(({ id, text }) => ({ id, text }));
}
