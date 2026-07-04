import type { ServerPrompt } from '../../supabase/journal';

/** A rename suggestion resolved against the live parts list. */
export interface RenameSuggestion<P> {
  prompt: ServerPrompt;
  part: P;
  suggestedName: string;
}

/**
 * Rename suggestions (`type === 'rename'`, from the detect-rename-candidates
 * worker stage) whose target part still exists — a stale prompt whose part was
 * renamed/deleted is dropped (targets are soft refs, like the disambiguate set).
 * Each carries the trimmed LLM-suggested name from the payload; a suggestion with
 * no usable name, or one equal to the part's current name (a no-op), is skipped.
 * Pure so the Parts screen and any test agree on the same set. Input order is
 * preserved (loadPrompts already sorts by priority).
 */
export function selectRenameSuggestions<P extends { id: string; name: string }>(
  serverPrompts: readonly ServerPrompt[],
  parts: readonly P[],
): RenameSuggestion<P>[] {
  const byId = new Map(parts.map((p) => [p.id, p] as const));
  const out: RenameSuggestion<P>[] = [];
  for (const prompt of serverPrompts) {
    if (prompt.type !== 'rename' || !prompt.targetId) continue;
    const part = byId.get(prompt.targetId);
    if (!part) continue;
    const suggestedName = (prompt.payload?.suggestedName ?? '').trim();
    if (!suggestedName || suggestedName === part.name) continue;
    out.push({ prompt, part, suggestedName });
  }
  return out;
}
