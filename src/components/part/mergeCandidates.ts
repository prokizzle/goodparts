import type { ServerPrompt } from '../../supabase/journal';

/** A merge candidate resolved against the live parts list. */
export interface MergeCandidate<P> {
  prompt: ServerPrompt;
  primary: P;
  secondary: P;
}

/**
 * Merge candidates (`type === 'disambiguate'`, from the detect-duplicates worker
 * stage): pairs of parts the pipeline thinks are the same. Both targets are soft
 * refs by id, so a prompt is dropped when either of its parts no longer exists in the
 * live parts list (e.g. it was merged or deleted away).
 * Pure so the Parts screen and the journal banner agree on the same set. Input
 * order is preserved (loadPrompts already sorts by priority).
 */
export function selectMergeCandidates<P extends { id: string }>(
  serverPrompts: readonly ServerPrompt[],
  parts: readonly P[],
): MergeCandidate<P>[] {
  const byId = new Map(parts.map((p) => [p.id, p] as const));
  const out: MergeCandidate<P>[] = [];
  for (const prompt of serverPrompts) {
    if (prompt.type !== 'disambiguate' || !prompt.targetId || !prompt.targetId2) continue;
    const primary = byId.get(prompt.targetId);
    const secondary = byId.get(prompt.targetId2);
    if (primary && secondary) out.push({ prompt, primary, secondary });
  }
  return out;
}

/** The merged name a candidate would apply: the LLM's suggestion, else the primary's
 *  name. Kept here so the Parts row and the journal banner label + merge identically. */
export function mergeCandidateName<P extends { name: string }>(
  candidate: MergeCandidate<P>,
): string {
  return candidate.prompt.payload?.suggestedName?.trim() || candidate.primary.name;
}
