export type SelfFindingPromptKind = 'body_settle' | 'curiosity' | 'noticing' | 'readiness';

export interface SelfFindingPrompt {
  readonly id: string;
  readonly kind: SelfFindingPromptKind;
  readonly text: string;
}

/** Copy seed for the first step of a Self-Finding Visit. It invites noticing without naming
 * Self as a part or making a clinical claim. */
export const SELF_FINDING_PROMPTS: readonly SelfFindingPrompt[] = [
  { id: 'body-settle', kind: 'body_settle', text: 'What helps your body feel a little more settled right now?' },
  { id: 'breath-space', kind: 'body_settle', text: 'Without changing anything, where do you notice the most space in your body?' },
  { id: 'curious-witness', kind: 'curiosity', text: 'Can you make a little room for curiosity about what is here?' },
  { id: 'who-notices', kind: 'noticing', text: 'What do you notice about the one who is noticing this moment?' },
  { id: 'gentle-distance', kind: 'noticing', text: 'Is there a gentle bit of distance between you and what you are feeling?' },
  { id: 'ready-enough', kind: 'readiness', text: 'Do you feel ready enough to turn toward a part, or would you rather pause?' },
  { id: 'kindness', kind: 'readiness', text: 'What would help you approach what is here with a little more kindness?' },
];

/** Rotate the seed so repeated Visits do not always begin with the same prompt. */
export function selectSelfFindingPrompts(offset: number, limit = SELF_FINDING_PROMPTS.length): readonly SelfFindingPrompt[] {
  if (limit <= 0) return [];
  const count = Math.min(limit, SELF_FINDING_PROMPTS.length);
  const normalizedOffset = Number.isFinite(offset) ? Math.trunc(offset) : 0;
  const start = ((normalizedOffset % SELF_FINDING_PROMPTS.length) + SELF_FINDING_PROMPTS.length)
    % SELF_FINDING_PROMPTS.length;
  return Array.from({ length: count }, (_, index) =>
    SELF_FINDING_PROMPTS[(start + index) % SELF_FINDING_PROMPTS.length]);
}
