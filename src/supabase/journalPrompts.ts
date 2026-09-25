/** Reflection prompts: seeding, loading and resolving. Split out of journal.ts (GOO-743); import from './journal'. */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';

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

/** Payload carried by a `disambiguate` prompt (the duplicate-part suggestion). */
export interface DisambiguatePayload {
  suggestedName?: string;
  confidence?: number;
  reason?: string;
}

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
}

function toPayload(value: unknown): DisambiguatePayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // Normalize per-field so a malformed jsonb (e.g. suggestedName: 123) can't
  // reach the UI and crash on `.trim()`; downstream code can trust the types.
  const v = value as Record<string, unknown>;
  return {
    suggestedName: typeof v.suggestedName === 'string' ? v.suggestedName : undefined,
    confidence: typeof v.confidence === 'number' ? v.confidence : undefined,
    reason: typeof v.reason === 'string' ? v.reason : undefined,
  };
}

/** The user's open server prompts, highest priority first. */
export async function loadPrompts(limit = 20): Promise<ServerPrompt[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('prompts')
    .select('id,type,text,target_kind,target_id,target_id_2,payload,priority')
    .eq('status', 'open')
    .order('priority', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (
    data as {
      id: string;
      type: string;
      text: string;
      target_kind: string | null;
      target_id: string | null;
      target_id_2: string | null;
      payload: unknown;
      priority: number;
    }[]
  ).map((r) => ({
    id: r.id,
    type: r.type,
    text: r.text,
    targetKind: r.target_kind,
    targetId: r.target_id,
    targetId2: r.target_id_2,
    payload: toPayload(r.payload),
    priority: r.priority,
  }));
}

/** Retire one of the user's open prompts: 'answered' (acted on) or 'dismissed'. */
export async function resolvePrompt(
  promptId: string,
  status: 'answered' | 'dismissed',
  expectedUid?: string | null,
): Promise<void> {
  await requireSupabaseSession();
  // A delayed prompt action must not be applied using a replacement account's session.
  const { error } = await withExpectedCaller(supabase.rpc('resolve_prompt', {
    p_prompt_id: promptId,
    p_status: status,
  }), expectedUid);
  if (error) throw fromPostgrestError(error);
}
