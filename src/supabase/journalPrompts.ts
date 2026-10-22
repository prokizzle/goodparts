/** Reflection prompts: seeding, loading and resolving. Split out of journal.ts (GOO-743); import from './journal'. */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';
import { parsePromptPayload, type PromptPayload } from './promptPayload';
import { vaultList, vaultPost, vaultReadsOn, vaultWritesOn } from '../vault/vaultClient';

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
  text: string;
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
    text: r.text,
    targetKind: r.target_kind,
    targetId: r.target_id,
    targetId2: r.target_id_2,
    payload: parsePromptPayload(r.payload),
    priority: r.priority,
    createdAt: r.created_at ?? null,
  };
}

export async function loadPrompts(limit = 20): Promise<ServerPrompt[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) return (await vaultList<PromptRow>('/prompts', limit)).map(rowToServerPrompt);
  const { data, error } = await supabase
    .from('prompts')
    .select('id,type,text,target_kind,target_id,target_id_2,payload,priority,created_at')
    .eq('status', 'open')
    .order('priority', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as PromptRow[]).map(rowToServerPrompt);
}

/** Retire one of the user's open prompts: 'answered' (acted on) or 'dismissed'. */
export async function resolvePrompt(
  promptId: string,
  status: 'answered' | 'dismissed',
  expectedUid?: string | null,
): Promise<void> {
  await requireSupabaseSession();
  if (vaultWritesOn()) {
    await vaultPost(`/prompts/${promptId}/resolve`, { status }, expectedUid);
    return;
  }
  // A delayed prompt action must not be applied using a replacement account's session.
  const { error } = await withExpectedCaller(supabase.rpc('resolve_prompt', {
    p_prompt_id: promptId,
    p_status: status,
  }), expectedUid);
  if (error) throw fromPostgrestError(error);
}
