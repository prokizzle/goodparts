/**
 * The two GOO-596 RPCs behind an entry's "Where this entry lives" block. Ids, booleans, times and
 * a route name only, so both go straight to PostgREST and never through the vault.
 *
 * Neither ever throws: the block is information, not a gate. A missing RPC (the app ships ahead of
 * the migration), no session, or any failure reads as no answer, which the block shows as
 * unchecked, and a lost route report leaves the route unknown.
 */
import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { isMissingRpcError } from './schemaErrors';
import type { ReportedAudioRoute } from '../services/entryResidency';

/** public.entry_provenance's raw answer, or null when there is none to read. */
export async function fetchEntryProvenance(entryId: string): Promise<unknown> {
  try {
    await requireSupabaseSession();
    const { data, error } = await supabase.rpc('entry_provenance', { p_entry_id: entryId });
    if (error) {
      if (!isMissingRpcError(error)) {
        Sentry.addBreadcrumb({ category: 'entry_provenance', level: 'warning', message: 'read failed', data: { code: error.code } });
      }
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

/**
 * Reports how the phone transcribed a take it just saved (record_entry_audio_route). Called once
 * the submit returned the entry id; the server writes it only while no route is recorded.
 */
export async function recordEntryAudioRoute(entryId: string, route: ReportedAudioRoute): Promise<void> {
  try {
    await requireSupabaseSession();
    const { error } = await supabase.rpc('record_entry_audio_route', { p_entry_id: entryId, p_route: route });
    if (error && !isMissingRpcError(error)) {
      Sentry.addBreadcrumb({ category: 'entry_provenance', level: 'warning', message: 'route not recorded', data: { code: error.code } });
    }
  } catch {
    // No session or no network: the route stays unknown, which the block says.
  }
}
