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

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value));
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
  if (Date.parse(draft.completedAt) < Date.parse(draft.createdAt)) return null;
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
    Date.parse(value.completed_at) < Date.parse(value.created_at) ||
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
