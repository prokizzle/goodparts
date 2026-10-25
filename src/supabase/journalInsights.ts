/** Reading insights through the vault (GOO-1034), and marking one read. */
import { supabase, requireSupabaseSession } from './config';
import { fromPostgrestError } from '../utils/errors';
import { rowToInsight, isInsightActive, type InsightRow } from './mappers';
import type { Insight } from '../data/model';
import { isVaultNotFound, vaultGet, vaultList } from '../vault/vaultClient';

export async function loadInsights(limit = 20): Promise<Insight[]> {
  await requireSupabaseSession();
  // vault_insights returns the active ones, sealed-only included, in the same row shape (GOO-1034).
  // isInsightActive guards the edge where expiry passes between the read and render.
  const items = await vaultList<InsightRow>('/insights', limit);
  return items.filter((row) => isInsightActive(row)).map(rowToInsight);
}

/** One insight for a detail route that was opened outside the cached top 20. */
export async function loadInsight(insightId: string): Promise<Insight | null> {
  await requireSupabaseSession();
  let row: InsightRow;
  try {
    row = (await vaultGet<{ insight: InsightRow }>(`/insights/${insightId}`)).insight;
  } catch (error) {
    if (isVaultNotFound(error)) return null;
    throw error;
  }
  return isInsightActive(row) ? rowToInsight(row) : null;
}

/** Mark an insight read (RLS + column grant allow only this field). */
export async function markInsightRead(insightId: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.from('insights').update({ is_read: true }).eq('id', insightId);
  if (error) throw fromPostgrestError(error);
}
