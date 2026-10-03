import type { ServerPrompt } from '../../../supabase/journal';
import { selectMergeCandidates, type MergeCandidate } from '../../part/mergeCandidates';
import { selectRenameSuggestions, type RenameSuggestion } from '../../settings/renamePrompts';
import { GROUP_TITLES } from './needsYouCopy';

type Named = { id: string; name: string };

export type NeedsYouGroup<P extends Named, M extends Named> =
  | { kind: 'partMerge'; title: string; items: MergeCandidate<P>[] }
  | { kind: 'personMerge'; title: string; items: MergeCandidate<M>[] }
  | { kind: 'rename'; title: string; items: RenameSuggestion<P>[] };

export interface NeedsYou<P extends Named, M extends Named> {
  groups: NeedsYouGroup<P, M>[];
  /** The number of cards shown, so the badge never counts a card that is not there. */
  count: number;
}

/**
 * The job-produced decisions the inbox shows (GOO-941), grouped Merge parts, Same person?,
 * Rename. Built from the same selectors the banners and Settings > Parts use, so every surface
 * agrees on the set and inherits their stale-target filtering: a prompt whose part or person is
 * gone is hidden and not counted. Reflection invitations (gap_fill, reflect) stay on Home.
 */
export function selectNeedsYou<P extends Named, M extends Named>(
  serverPrompts: readonly ServerPrompt[],
  parts: readonly P[],
  mentions: readonly M[],
): NeedsYou<P, M> {
  const all: NeedsYouGroup<P, M>[] = [
    { kind: 'partMerge', title: GROUP_TITLES.partMerge, items: selectMergeCandidates(serverPrompts, parts) },
    {
      kind: 'personMerge',
      title: GROUP_TITLES.personMerge,
      items: selectMergeCandidates(serverPrompts, mentions, 'person'),
    },
    { kind: 'rename', title: GROUP_TITLES.rename, items: selectRenameSuggestions(serverPrompts, parts) },
  ];
  const groups = all.filter((g) => g.items.length > 0);
  return { groups, count: groups.reduce((n, g) => n + g.items.length, 0) };
}
