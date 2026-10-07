import { BENIGN_IDIOMS, detectCrisisSignal, normalizeForMatch } from '../services/crisisSignal';
import { isSelfName } from '../services/unsentLetterAddressee';
import { PART_CRISIS_TERMS } from '../services/partCrisisTerms';

/** The evaluated types (backend decision 028): polarized is an unordered pair (GOO-955). */
export type SystemEdgeType = 'supportive' | 'polarized';

export interface SystemEdge {
  id: string;
  type: SystemEdgeType;
  source: { id: string; name: string; role: string };
  target: { id: string; name: string; role: string };
  entries: { id: string; createdAt: string }[];
}

type Candidate = Record<string, unknown>;

const PROTECTOR_ROLES = ['MANAGER', 'FIREFIGHTER', 'PROTECTOR', 'UNKNOWN'];
/** Allowed endpoint roles per type; UNKNOWN stands in for one endpoint at most. */
const ENDPOINT_ROLES: Record<SystemEdgeType, { source: string[]; target: string[] }> = {
  supportive: { source: PROTECTOR_ROLES, target: ['EXILE', 'UNKNOWN'] },
  polarized: { source: PROTECTOR_ROLES, target: PROTECTOR_ROLES },
};

function edgeType(value: unknown): SystemEdgeType | null {
  return value === 'supportive' || value === 'polarized' ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function isCrisisAdjacent(candidate: Candidate, side: 'source' | 'target'): boolean {
  const values = [
    candidate[`${side}_name`], candidate[`${side}_description`], candidate[`${side}_summary`],
    ...strings(candidate[`${side}_name_aliases`]),
    ...strings(candidate[`${side}_beliefs`]), ...strings(candidate[`${side}_triggers`]),
  ].filter((value): value is string => typeof value === 'string' && value.length > 0);
  if (detectCrisisSignal(values).detected) return true;
  const idioms = BENIGN_IDIOMS.map((idiom) => ` ${normalizeForMatch(idiom)} `);
  const normalized = values.map((value) => idioms.reduce(
    (text, idiom) => text.split(idiom).join(' '), ` ${normalizeForMatch(value)} `,
  ));
  return PART_CRISIS_TERMS.some((phrase) => normalized.some((value) => value.includes(` ${phrase} `)));
}

function toEdge(value: unknown): SystemEdge | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const candidate = value as Candidate;
  const type = edgeType(candidate.relationship_type);
  if (!type ||
    typeof candidate.relationship_id !== 'string' ||
    typeof candidate.source_part_id !== 'string' || typeof candidate.source_name !== 'string' ||
    typeof candidate.source_role !== 'string' || typeof candidate.target_part_id !== 'string' ||
    typeof candidate.target_name !== 'string' || typeof candidate.target_role !== 'string' ||
    isCrisisAdjacent(candidate, 'source') || isCrisisAdjacent(candidate, 'target') ||
    !Array.isArray(candidate.evidence)) return null;

  if (isSelfName(candidate.source_name) || isSelfName(candidate.target_name)) return null;

  const sourceRole = candidate.source_role.trim().toUpperCase();
  const targetRole = candidate.target_role.trim().toUpperCase();
  const roles = ENDPOINT_ROLES[type];
  if (!roles.source.includes(sourceRole) || !roles.target.includes(targetRole) ||
    (sourceRole === 'UNKNOWN' && targetRole === 'UNKNOWN')) return null;

  const evidence = candidate.evidence.filter((entry): entry is Candidate =>
    typeof entry === 'object' && entry !== null && !Array.isArray(entry));
  const allowed = evidence.filter((entry) =>
    entry.sourceKind === 'lived_take' || entry.sourceKind === 'other_seed');
  const entryIds = new Set(allowed.map((entry) => entry.entryId).filter((id): id is string =>
    typeof id === 'string' && id.trim().length > 0));
  const hasUnknown = sourceRole === 'UNKNOWN' || targetRole === 'UNKNOWN';
  const dismissed = candidate.user_verdict === 'dismissed';
  const sameVerdictType = candidate.user_verdict_type === candidate.relationship_type;
  if (dismissed && sameVerdictType) return null;
  const floor = Math.max(1, (hasUnknown ? 3 : 2) - (candidate.user_verdict === 'confirmed' && sameVerdictType ? 1 : 0));
  if (entryIds.size < floor) return null;

  const entries = evidence.filter((entry) => entryIds.has(String(entry.entryId)))
    .map((entry) => ({ id: String(entry.entryId), createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '' }));
  return {
    id: candidate.relationship_id,
    type,
    source: { id: candidate.source_part_id, name: candidate.source_name, role: candidate.source_role },
    target: { id: candidate.target_part_id, name: candidate.target_name, role: candidate.target_role },
    entries,
  };
}

/** Convert RPC candidates to safe, eligible display rows; never forwards model text or strength. */
export function mapSystemEdges(value: unknown): SystemEdge[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    const edge = toEdge(candidate);
    return edge ? [edge] : [];
  });
}
