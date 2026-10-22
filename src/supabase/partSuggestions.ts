/**
 * The person's verdict on a part suggested from imported writing (GOO-784; decision 020).
 * `confirm_part_suggestion` is the only path from a suggestion to a part, and its `p_name` is the
 * rename. Dismissing writes nothing to the map.
 */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';
import { vaultPost, vaultWritesOn } from '../vault/vaultClient';

/** Keeps the suggestion as a part, under `name` when given, and resolves the part's id. */
export async function confirmPartSuggestion(suggestionId: string, name?: string): Promise<string> {
  const uid = await requireSupabaseSession();
  const data = vaultWritesOn()
    ? (await vaultPost<{ id: unknown }>(`/part-suggestions/${suggestionId}/confirm`, { name: name ?? null }, uid)).id
    : await confirmThroughRpc(suggestionId, name ?? null, uid);
  if (typeof data !== 'string') throw new Error('confirm_part_suggestion returned no part id');
  return data;
}

async function confirmThroughRpc(suggestionId: string, name: string | null, uid: string): Promise<unknown> {
  const { data, error } = await withExpectedCaller(
    supabase.rpc('confirm_part_suggestion', { p_suggestion_id: suggestionId, p_name: name }),
    uid,
  );
  if (error) throw fromPostgrestError(error);
  return data;
}

async function dismiss(rpc: 'dismiss_part_suggestion' | 'dismiss_part_suggestion_run', args: Record<string, string>): Promise<void> {
  const uid = await requireSupabaseSession();
  const { error } = await withExpectedCaller(supabase.rpc(rpc, args), uid);
  if (error) throw fromPostgrestError(error);
}

export const dismissPartSuggestion = (suggestionId: string): Promise<void> =>
  dismiss('dismiss_part_suggestion', { p_suggestion_id: suggestionId });

/** Lets every suggestion in the batch go, including any the worker has not written yet. */
export const dismissPartSuggestionRun = (runId: string): Promise<void> =>
  dismiss('dismiss_part_suggestion_run', { p_run_id: runId });
