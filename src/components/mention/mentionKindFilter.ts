import type { Mention } from '../../data/model';

/** GOO-458: the Mentions tab's kind rail. Kinds have existed end-to-end since
 *  GOO-328/329, but the tab rendered a flat list — pets and places were
 *  invisible as a structure. The rail shows only kinds that exist (a chip for
 *  an empty kind is a dead filter) and hides entirely when everything is one
 *  kind: All + People alone says nothing. */

export type MentionKindFilter = 'all' | Mention['type'];

export interface KindFilterChip {
  key: MentionKindFilter;
  label: string;
  count: number;
}

// Complete over the union — a Partial would force a dead fallback branch at
// the use site (KIND_ORDER can only contain these keys).
// Keyed by NORMALIZED type (scenario folds into situation above).
const KIND_LABELS: Record<string, string> = {
  person: 'People',
  pet: 'Pets',
  place: 'Places',
  situation: 'Situations',
};

const KIND_ORDER = ['person', 'pet', 'place', 'situation'] as const;

/** The Firestore fallback path tolerates casing/whitespace variance in stored
 *  types (mentionTypeGlyph trims + lowercases for the same reason) — counting
 *  and filtering must see the same normalization or 'PLACE' rows silently
 *  vanish from the rail. */
function normalizeType(type: string): string {
  const t = type.trim().toLowerCase();
  // Two spellings of the same idea; two chips both labeled "Situations" would
  // be indistinguishable dead weight. One chip, combined count, filter matches
  // both raw values.
  return t === 'scenario' ? 'situation' : t;
}

export function mentionKindChips(mentions: ReadonlyArray<Pick<Mention, 'type'>>): KindFilterChip[] {
  const counts = new Map<string, number>();
  for (const m of mentions) {
    const t = normalizeType(m.type);
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const present = KIND_ORDER.map((k) => ({
    key: k as MentionKindFilter,
    label: KIND_LABELS[k],
    count: counts.get(k) ?? 0,
  })).filter((chip) => chip.count > 0);
  if (present.length < 2) return [];
  return [{ key: 'all', label: 'All', count: mentions.length }, ...present];
}

export function filterMentionsByKind<T extends Pick<Mention, 'type'>>(
  mentions: ReadonlyArray<T>,
  filter: MentionKindFilter,
): T[] {
  return filter === 'all'
    ? [...mentions]
    : mentions.filter((m) => normalizeType(m.type) === filter);
}

/** A remembered filter whose kind vanished (last pet merged away, data
 *  refresh) must fall back to 'all' — filtering by a chip that no longer
 *  exists renders an inexplicably empty list. */
export function resolveKindFilter(
  chips: ReadonlyArray<KindFilterChip>,
  remembered: MentionKindFilter,
): MentionKindFilter {
  return chips.some((c) => c.key === remembered) ? remembered : 'all';
}
