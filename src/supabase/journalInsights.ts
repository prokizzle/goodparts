/** Reading and updating insights across independently deployed app and schema versions. */
import { supabase, requireSupabaseSession } from './config';
import { isMissingEmbedError, isMissingInsightDetailColumnError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
import { rowToInsight, isInsightActive, type InsightRow } from './mappers';
import type { Insight } from '../data/model';
import { isVaultNotFound, vaultGet, vaultList, vaultReadsOn } from '../vault/vaultClient';

const INSIGHT_COLUMNS =
  'id,type,title,body,detail_body,icon,accent_color,priority,is_read,created_at,expires_at';
const LEGACY_INSIGHT_COLUMNS =
  'id,type,title,body,icon,accent_color,priority,is_read,created_at,expires_at';

// Embed citations so opening the tab takes one round trip; RLS scopes both sides to the owner.
const INSIGHT_EVIDENCE_EMBED = 'insight_entries(entries(id,title,summary,created_at))';
const INSIGHT_PARTS_EMBED = 'insight_parts(parts(id,name,role_category))';
const INSIGHT_SELECT = `${INSIGHT_COLUMNS},${INSIGHT_EVIDENCE_EMBED},${INSIGHT_PARTS_EMBED}`;
const LEGACY_INSIGHT_SELECT = `${LEGACY_INSIGHT_COLUMNS},${INSIGHT_EVIDENCE_EMBED}`;

type InsightSelect<T> = (columns: string) => PromiseLike<{
  data: T;
  error: { message: string; code?: string | null; details?: string | null; hint?: string | null } | null;
}>;

/** Keep list and detail readers compatible with staggered app and schema deployments. */
async function selectInsightsWithSchemaFallback<T>(select: InsightSelect<T>): Promise<T> {
  let { data, error } = await select(INSIGHT_SELECT);
  let legacyColumns = false;

  if (error && isMissingInsightDetailColumnError(error)) {
    legacyColumns = true;
    ({ data, error } = await select(LEGACY_INSIGHT_SELECT));
  }

  if (error && isMissingEmbedError(error)) {
    ({ data, error } = await select(legacyColumns ? LEGACY_INSIGHT_COLUMNS : INSIGHT_COLUMNS));
  }
  if (error) throw fromPostgrestError(error);
  return data;
}

export async function loadInsights(limit = 20): Promise<Insight[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    // vault_insights returns the active ones, sealed-only included, in the same row shape (GOO-1034).
    const items = await vaultList<InsightRow>('/insights', limit);
    return items.filter((row) => isInsightActive(row)).map(rowToInsight);
  }
  const nowIso = new Date().toISOString();
  const select = (columns: string) =>
    supabase
      .from('insights')
      .select(columns)
      // Filter expiry server-side so `limit` counts active rows, not expired ones.
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .order('created_at', { ascending: false })
      .limit(limit);

  const data = await selectInsightsWithSchemaFallback(select);
  // isInsightActive guards the edge where expiry passes between query and render.
  return (data as unknown as InsightRow[]).filter((row) => isInsightActive(row)).map(rowToInsight);
}

/** One insight for a detail route that was opened outside the cached top 20. */
export async function loadInsight(insightId: string): Promise<Insight | null> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    let row: InsightRow;
    try {
      row = (await vaultGet<{ insight: InsightRow }>(`/insights/${insightId}`)).insight;
    } catch (error) {
      if (isVaultNotFound(error)) return null;
      throw error;
    }
    return isInsightActive(row) ? rowToInsight(row) : null;
  }
  const select = (columns: string) =>
    supabase.from('insights').select(columns).eq('id', insightId).maybeSingle();
  const data = await selectInsightsWithSchemaFallback(select);
  if (!data) return null;
  const row = data as unknown as InsightRow;
  return isInsightActive(row) ? rowToInsight(row) : null;
}

/** Mark an insight read (RLS + column grant allow only this field). */
export async function markInsightRead(insightId: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.from('insights').update({ is_read: true }).eq('id', insightId);
  if (error) throw fromPostgrestError(error);
}
