import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';
import { mapSystemEdges, type SystemEdge } from './systemEdgesMapper';
import { vaultGet, vaultReadsOn } from '../vault/vaultClient';

async function readEdges(rpc: 'system_edges' | 'system_edges_for_part', partId?: string): Promise<SystemEdge[]> {
  const uid = await requireSupabaseSession();
  if (vaultReadsOn()) {
    // The vault returns the candidates with each endpoint's sealed text opened into the same fields
    // (GOO-1034), so the mapper's crisis check runs over text the direct RPCs hide.
    const { items } = await vaultGet<{ items: unknown[] }>('/system/edges', { part_id: partId ?? null });
    return mapSystemEdges(items);
  }
  const request = rpc === 'system_edges'
    ? supabase.rpc(rpc)
    : supabase.rpc(rpc, { p_part_id: partId });
  const { data, error } = await withExpectedCaller(request, uid);
  if (error) throw fromPostgrestError(error);
  return mapSystemEdges(data);
}

export const getSystemEdges = (): Promise<SystemEdge[]> => readEdges('system_edges');
export const getSystemEdgesForPart = (partId: string): Promise<SystemEdge[]> =>
  readEdges('system_edges_for_part', partId);

async function setVerdict(rpc: 'dismiss_part_relationship' | 'confirm_part_relationship', relationshipId: string): Promise<void> {
  const uid = await requireSupabaseSession();
  const { error } = await withExpectedCaller(
    supabase.rpc(rpc, { p_relationship_id: relationshipId }), uid);
  if (error) throw fromPostgrestError(error);
}

export const dismissPartRelationship = (relationshipId: string): Promise<void> =>
  setVerdict('dismiss_part_relationship', relationshipId);
export const confirmPartRelationship = (relationshipId: string): Promise<void> =>
  setVerdict('confirm_part_relationship', relationshipId);
