import { localDayNumber } from '../../utils/localDay';
import { generatePrompts, type PromptSeed } from '../journal/promptGenerator';
import { starterQuestions } from '../journal/seedRotation';

/** A starter question: its generated-prompt id, which Home's daily pick can be pinned to (GOO-1109). */
export interface StarterQuestion {
  id: string;
  text: string;
}

/**
 * The last onboarding step's three cards for these answers and the local day (GOO-1115): an
 * archetype question, a focus question (general without a focus) and a general one. The first is
 * the question Home shows that day, so it can be labelled today's question.
 */
export function onboardingPreviewPrompts(seed: PromptSeed, nowMs: number = Date.now()): StarterQuestion[] {
  return starterQuestions(generatePrompts([], [], seed), localDayNumber(nowMs)).map(({ id, text }) => ({ id, text }));
}
