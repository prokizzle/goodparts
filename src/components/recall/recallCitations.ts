/**
 * The chips under a recall answer (GOO-788): one per cite id that resolves to a record on this
 * device, each opening that record's existing detail screen. An entry opens /entry/[id], a part
 * /part/[id], and a person or situation /mention/[id].
 *
 * Labels reuse the insight evidence rows' rules: an entry shows its title, else its summary, else
 * its date, and never its raw id. A cite that does not resolve is left out rather than shown as a
 * chip that opens nothing; recallView downgrades an answer left with no entry chip.
 *
 * Pure: no I/O, no clock, no mutation of its inputs.
 */

import type { RecallCitation, RecallCitationKind } from '../../services/recallView';
import { recallMentionKind } from '../../services/recallCandidates';
import { evidenceLabel } from '../journal/insightEvidenceSelectors';
import { entryRefLabel } from '../journal/insightRefs';
import { RECALL_COPY } from './recallCopy';

export interface RecallCitationLookup {
  readonly entries: readonly {
    readonly id: string;
    readonly title?: string;
    readonly createdAt?: Date;
    readonly analysis?: { readonly summary?: string };
  }[];
  readonly parts: readonly { readonly id: string; readonly name: string }[];
  readonly mentions: readonly { readonly id: string; readonly name: string; readonly type: string }[];
}

type Entry = RecallCitationLookup['entries'][number];

const A11Y_PREFIX: Readonly<Record<RecallCitationKind, string>> = {
  entry: RECALL_COPY.citationEntry,
  part: RECALL_COPY.citationPart,
  person: RECALL_COPY.citationPerson,
  situation: RECALL_COPY.citationSituation,
};

/** A chip's spoken label: what opening it does, then the record's name. */
export function citationA11yLabel(kind: RecallCitationKind, label: string): string {
  return `${A11Y_PREFIX[kind]}: ${label}`;
}

function entryLabel(entry: Entry): string {
  const summary = entry.analysis?.summary;
  if (entry.title?.trim() || summary?.trim()) {
    return evidenceLabel({ id: entry.id, title: entry.title, summary, createdAt: entry.createdAt });
  }
  return entryRefLabel(entry.id, [entry]);
}

function citation(id: string, lookup: RecallCitationLookup): RecallCitation | null {
  const entry = lookup.entries.find((item) => item.id === id);
  if (entry) {
    const label = entryLabel(entry);
    return { id, kind: 'entry', label, a11yLabel: citationA11yLabel('entry', label), href: { pathname: '/entry/[id]', params: { id } } };
  }
  const part = lookup.parts.find((item) => item.id === id);
  if (part) {
    return {
      id,
      kind: 'part',
      label: part.name,
      a11yLabel: citationA11yLabel('part', part.name),
      href: { pathname: '/part/[id]', params: { id } },
    };
  }
  const mention = lookup.mentions.find((item) => item.id === id);
  if (mention) {
    const kind = recallMentionKind(mention.type);
    return {
      id,
      kind,
      label: mention.name,
      a11yLabel: citationA11yLabel(kind, mention.name),
      href: { pathname: '/mention/[id]', params: { id } },
    };
  }
  return null;
}

export function recallCitations(citeIds: readonly string[], lookup: RecallCitationLookup): RecallCitation[] {
  return citeIds
    .map((id) => citation(id, lookup))
    .filter((item): item is RecallCitation => item !== null);
}
