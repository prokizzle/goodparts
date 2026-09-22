export const SELF_FINDING_KIND = 'self_finding' as const;

export interface SelfFindingPracticeDraft {
  promptId: string;
  createdAt: string;
  completedAt?: string | null;
  label?: string | null;
}

/** DB-ready shape: a self-finding practice has provenance, never a part identity or role. */
export interface SelfFindingPracticeRow {
  kind: typeof SELF_FINDING_KIND;
  part_id: null;
  prompt_id: string;
  created_at: string;
  completed_at: string;
  label: string | null;
}

function timestampNanos(value: unknown): bigint | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, fraction, digits, zone] = match;
  const calendar = new Date(0);
  calendar.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  calendar.setUTCHours(Number(hour), Number(minute), Number(second), 0);
  const parsed = Date.parse(fraction ? value.replace(fraction, '.000') : value);
  if (
    !Number.isFinite(parsed) ||
    !(Number(zone.slice(1, 3)) <= 23 &&
      Number(zone.slice(4, 6)) <= 59 &&
      calendar.getUTCFullYear() === Number(year) &&
      calendar.getUTCMonth() === Number(month) - 1 &&
      calendar.getUTCDate() === Number(day) &&
      calendar.getUTCHours() === Number(hour) &&
      calendar.getUTCMinutes() === Number(minute) &&
      calendar.getUTCSeconds() === Number(second))
  ) return null;
  return BigInt(parsed) * 1_000_000n + BigInt((digits ?? '').padEnd(9, '0'));
}

function isTimestamp(value: unknown): value is string {
  return timestampNanos(value) !== null;
}

function isEarlier(left: string, right: string): boolean {
  return timestampNanos(left)! < timestampNanos(right)!;
}

function cleanLabel(value: string | null | undefined): string | null {
  const label = value?.trim() ?? '';
  return label.length > 0 ? label : null;
}

/** Only completed practices are persistable; abandoning a draft returns no row to write. */
export function toSelfFindingPracticeRow(
  draft: SelfFindingPracticeDraft,
): SelfFindingPracticeRow | null {
  if (!draft.promptId.trim() || !isTimestamp(draft.createdAt) || !isTimestamp(draft.completedAt)) {
    return null;
  }
  if (isEarlier(draft.completedAt, draft.createdAt)) return null;
  return {
    kind: SELF_FINDING_KIND,
    part_id: null,
    prompt_id: draft.promptId.trim(),
    created_at: draft.createdAt,
    completed_at: draft.completedAt,
    label: cleanLabel(draft.label),
  };
}

/** Reads are deliberately strict: malformed or part-shaped rows disappear rather than mutate state. */
export function parseSelfFindingPractice(raw: unknown): SelfFindingPracticeRow | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (
    value.kind !== SELF_FINDING_KIND ||
    value.part_id !== null ||
    'role_category' in value ||
    'name' in value ||
    typeof value.prompt_id !== 'string' ||
    !value.prompt_id.trim() ||
    !isTimestamp(value.created_at) ||
    !isTimestamp(value.completed_at) ||
    isEarlier(value.completed_at as string, value.created_at as string) ||
    (value.label !== null && typeof value.label !== 'string')
  ) {
    return null;
  }
  return {
    kind: SELF_FINDING_KIND,
    part_id: null,
    prompt_id: value.prompt_id.trim(),
    created_at: value.created_at,
    completed_at: value.completed_at,
    label: cleanLabel(value.label as string | null | undefined),
  };
}
