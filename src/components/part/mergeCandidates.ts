import type { ServerPrompt } from '../../supabase/journal';

/** A merge candidate resolved against the live parts list. */
export interface MergeCandidate<P> {
  prompt: ServerPrompt;
  primary: P;
  secondary: P;
}

/**
 * Merge candidates (`type === 'disambiguate'`, from the detect-duplicates /
 * detect-person-duplicates worker stages): pairs the pipeline thinks are the same.
 * `targetKind` selects parts ('part', default) or people ('person') — the two share
 * the disambiguate type but differ by kind, so a person prompt's ids never resolve
 * against parts (or vice versa). A null target_kind (legacy rows, from before the
 * person stage existed) counts as 'part', the historical default. Both targets are
 * soft refs by id, so a prompt is dropped when either item no longer exists.
 * Pure so every surface agrees on the same set. Input order is preserved (loadPrompts
 * already sorts by priority).
 */
export function selectMergeCandidates<P extends { id: string }>(
  serverPrompts: readonly ServerPrompt[],
  items: readonly P[],
  targetKind: 'part' | 'person' = 'part',
): MergeCandidate<P>[] {
  const byId = new Map(items.map((p) => [p.id, p] as const));
  const out: MergeCandidate<P>[] = [];
  for (const prompt of serverPrompts) {
    // Legacy rows (before the person stage) have a null target_kind; treat them as
    // 'part', the historical default — so old part prompts still surface, and a
    // 'person' query never picks them up.
    const kind = prompt.targetKind ?? 'part';
    if (prompt.type !== 'disambiguate' || kind !== targetKind) continue;
    if (!prompt.targetId || !prompt.targetId2) continue;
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
