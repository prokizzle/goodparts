/** Reflection prompts: seeding, loading and resolving. Split out of journal.ts (GOO-743); import from './journal'.
 *  Loading and resolving go through the vault (GOO-1034 PR4); seeding stays direct, as the
 *  onboarding answers it takes are the RPC's to write. */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';
import { parsePromptPayload, type PromptPayload } from './promptPayload';
import { vaultList, vaultPost } from '../vault/vaultClient';

export async function seedPrompts(
  firstPart: string | null,
  focus: string | null,
  /** The account whose onboarding answers these are; see submitEntry (GOO-557). */
  expectedUid?: string | null,
): Promise<void> {
  await requireSupabaseSession();
  const { error } = await withExpectedCaller(
    supabase.rpc('seed_prompts', {
      p_first_part: firstPart,
      p_focus: focus,
    }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
}

/** Payload carried by a `disambiguate` or `rename` prompt; see promptPayload.ts. */
export type DisambiguatePayload = PromptPayload;

/** Server-generated typed prompt (the prompt-driven data-quality loop). */
export interface ServerPrompt {
  id: string;
  type: string;
  text: string;
  targetKind: string | null;
  targetId: string | null;
  /** Second target — the other part id for a `disambiguate` (merge) suggestion. */
  targetId2: string | null;
  /** Free-form jsonb; for `disambiguate` it's a DisambiguatePayload. */
  payload: DisambiguatePayload | null;
  priority: number;
  /** When the prompt was raised (ISO string): the "Noticed <date>" provenance (GOO-941).
   *  Optional so locally built prompts need not invent one. */
  createdAt?: string | null;
}

/**
 * How many open prompts the store keeps. The "Needs you" inbox lists every open decision, not
 * the top one, so the cap must not hide any: merge and rename prompts rank above reflections
 * (priority 4 vs 2) and the largest open set seen in production is 7 (GOO-941).
 */
export const OPEN_PROMPTS_LIMIT = 50;

/** The user's open server prompts, highest priority first. */
interface PromptRow {
  id: string;
  type: string;
  /** Nullable: the column is, and the vault's opener can return null for a sealed row. */
  text: string | null;
  target_kind: string | null;
  target_id: string | null;
  target_id_2: string | null;
  payload: unknown;
  priority: number;
  created_at?: string | null;
}

function rowToServerPrompt(r: PromptRow): ServerPrompt {
  return {
    id: r.id,
    type: r.type,
    text: r.text ?? '',
    targetKind: r.target_kind,
    targetId: r.target_id,
    targetId2: r.target_id_2,
    payload: parsePromptPayload(r.payload),
    priority: r.priority,
    createdAt: r.created_at ?? null,
  };
}

/** A prompt with nothing to ask has no card and no New chip; dropping it here keeps every reader
 *  (Home's cards, the completion card, the novelty keys) off a blank one (goodparts-e6v). */
function hasText(p: ServerPrompt): boolean {
  return p.text.trim() !== '';
}

export async function loadPrompts(limit = 20): Promise<ServerPrompt[]> {
  await requireSupabaseSession();
  return (await vaultList<PromptRow>('/prompts', limit)).map(rowToServerPrompt).filter(hasText);
}

/** Retire one of the user's open prompts: 'answered' (acted on) or 'dismissed'. */
export async function resolvePrompt(
  promptId: string,
  status: 'answered' | 'dismissed',
  expectedUid?: string | null,
): Promise<void> {
  await requireSupabaseSession();
  // A delayed prompt action must not be applied using a replacement account's session.
  await vaultPost(`/prompts/${promptId}/resolve`, { status }, expectedUid);
}
