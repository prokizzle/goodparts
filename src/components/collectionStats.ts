/** A single number + caption in the collection stats card (GOO-309). */
export interface StatItem {
  value: string;
  label: string;
}

const count = (n: number, singular: string, plural: string): StatItem => ({
  value: String(n),
  label: n === 1 ? singular : plural,
});

const distinct = (values: readonly (string | null | undefined)[]): number =>
  new Set(values.map((v) => (v ?? '').toLowerCase()).filter(Boolean)).size;

const sumFrequency = (items: readonly { frequency?: number | null }[]): number =>
  items.reduce((total, item) => total + (item.frequency ?? 0), 0);

/** Summary stats for the Parts tab card: how many parts, entries across them all,
 *  and how many distinct IFS roles are represented. Tolerates missing frequency /
 *  role (the Supabase path doesn't guarantee either). */
export function partsStats(
  parts: readonly { roleCategory?: string | null; frequency?: number | null }[],
): StatItem[] {
  return [
    count(parts.length, 'part', 'parts'),
    count(sumFrequency(parts), 'entry', 'entries'),
    count(distinct(parts.map((p) => p.roleCategory)), 'role', 'roles'),
  ];
}

/** Summary stats for the Mentions tab card: how many mentions, entries across them
 *  all, and how many distinct mention types (person / place / …). */
export function mentionsStats(
  mentions: readonly { type?: string | null; frequency?: number | null }[],
): StatItem[] {
  return [
    count(mentions.length, 'mention', 'mentions'),
    count(sumFrequency(mentions), 'entry', 'entries'),
    count(distinct(mentions.map((m) => m.type)), 'type', 'types'),
  ];
}
