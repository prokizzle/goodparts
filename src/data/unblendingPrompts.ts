import library from './unblending-prompts.json';

/**
 * The static unblending prompts a part Visit offers (GOO-608).
 *
 * `unblending-prompts.json` is generated from backend/supabase/manifests/unblending-prompts.json
 * by scripts/generate-app-contracts.mjs, so the app and the Visit RPCs validate against one list.
 * Edit the backend manifest, never the copy. The manifest records where the copy comes from and
 * why there is no Self prompt.
 */

export type UnblendingRole = 'PROTECTOR' | 'EXILE' | 'FIREFIGHTER' | 'MANAGER' | 'UNKNOWN';

export interface UnblendingPrompt {
  readonly id: string;
  readonly role: UnblendingRole;
  readonly title: string;
  readonly text: string;
  /** Turns toward an exile, so the Visit asks the protecting part's permission first (GOO-694). */
  readonly exileForward: boolean;
}

export const UNBLENDING_PROMPTS: readonly UnblendingPrompt[] = library.prompts as UnblendingPrompt[];

export const UNBLENDING_FALLBACK_ROLE: UnblendingRole = 'UNKNOWN';

/** The prompts for a part's role. A missing or unrecognised role gets the UNKNOWN prompts. */
export function unblendingPromptsFor(role: string | null | undefined): readonly UnblendingPrompt[] {
  const matching = UNBLENDING_PROMPTS.filter((p) => p.role === role);
  return matching.length > 0 ? matching : UNBLENDING_PROMPTS.filter((p) => p.role === UNBLENDING_FALLBACK_ROLE);
}

/** Whether `id` names a prompt in the library, which a recorded Visit must cite. */
export function isUnblendingPromptId(id: string | null | undefined): boolean {
  return UNBLENDING_PROMPTS.some((p) => p.id === id);
}
