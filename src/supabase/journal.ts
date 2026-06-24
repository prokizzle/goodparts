import { supabase, ensureSupabaseAuth } from './config';
import {
  rowToEntry,
  rowToPart,
  rowToMention,
  rowToInsight,
  isInsightActive,
  type EntryRow,
  type PartRow,
  type PersonRow,
  type InsightRow,
} from './mappers';
import type { JournalEntry, Part, Mention, Insight } from '../data/model';

/** Server-side admit: gate + atomic create + enqueue. Returns the new entry id. */
export async function submitEntry(transcript: string, audioDuration?: number): Promise<string> {
  const trimmed = transcript.trim();
  if (trimmed.length === 0) throw new Error('Cannot submit an empty entry');
  await ensureSupabaseAuth();
  const { data, error } = await supabase.rpc('submit_entry', {
    p_transcript: trimmed,
    p_audio_duration: audioDuration ?? null,
  });
  if (error) throw error;
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('submit_entry returned an unexpected response');
  }
  return data;
}

export async function loadEntries(limit = 50): Promise<JournalEntry[]> {
  await ensureSupabaseAuth();
  const { data, error } = await supabase
    .from('entries')
    .select('id,transcript,cleaned_transcript,status,analysis_error,mood_primary,themes,summary,created_at,updated_at,entry_parts(count)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data as EntryRow[]).map(rowToEntry);
}

export async function loadParts(limit = 200): Promise<Part[]> {
  await ensureSupabaseAuth();
  const { data, error } = await supabase
    .from('parts')
    .select('id,name,canonical_name,role_category,description,frequency,color,first_seen,last_seen')
    .order('frequency', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data as PartRow[]).map(rowToPart);
}

export async function loadMentions(limit = 200): Promise<Mention[]> {
  await ensureSupabaseAuth();
  const { data, error } = await supabase
    .from('persons')
    .select('id,name,canonical_name,relationship,frequency,summary,first_mentioned,last_mentioned')
    .order('frequency', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data as PersonRow[]).map(rowToMention);
}

export async function loadInsights(limit = 20): Promise<Insight[]> {
  await ensureSupabaseAuth();
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('insights')
    .select('id,type,title,body,icon,accent_color,priority,is_read,created_at,expires_at')
    // Filter expiry server-side so `limit` counts active rows, not expired ones.
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  // isInsightActive guards the edge where expiry passes between query and render.
  return (data as InsightRow[]).filter((r) => isInsightActive(r)).map(rowToInsight);
}

/** Mark an insight read (RLS + column grant allow only this field). */
export async function markInsightRead(insightId: string): Promise<void> {
  await ensureSupabaseAuth();
  const { error } = await supabase.from('insights').update({ is_read: true }).eq('id', insightId);
  if (error) throw error;
}

/** The per-entry parts (entry_parts join rows) for a single entry. */
export async function loadEntryParts(
  entryId: string,
): Promise<
  { partId: string; name: string; roleCategory: string; quote: string | null; sentiment: number | null }[]
> {
  await ensureSupabaseAuth();
  const { data, error } = await supabase
    .from('entry_parts')
    .select('part_id,name,role_category,quote,sentiment')
    .eq('entry_id', entryId);
  if (error) throw error;
  return (
    data as {
      part_id: string | null;
      name: string;
      role_category: string;
      quote: string | null;
      sentiment: number | null;
    }[]
  )
    // Drop rows whose part wasn't resolved rather than fabricating an empty id.
    .filter(
      (
        r,
      ): r is {
        part_id: string;
        name: string;
        role_category: string;
        quote: string | null;
        sentiment: number | null;
      } => r.part_id != null,
    )
    .map((r) => ({
      partId: r.part_id,
      name: r.name,
      roleCategory: (r.role_category || 'unknown').toLowerCase(),
      quote: r.quote ?? null,
      sentiment: typeof r.sentiment === 'number' ? r.sentiment : null,
    }));
}

/** The per-entry persons/places mentioned (entry_persons join rows) for one entry. */
export async function loadEntryPersons(
  entryId: string,
): Promise<{ personId: string | null; name: string; context: string | null }[]> {
  await ensureSupabaseAuth();
  const { data, error } = await supabase
    .from('entry_persons')
    .select('person_id,name,context')
    .eq('entry_id', entryId);
  if (error) throw error;
  return (data as { person_id: string | null; name: string; context: string | null }[]).map((r) => ({
    personId: r.person_id,
    name: r.name,
    context: r.context ?? null,
  }));
}

/** Re-run the pipeline for an existing entry (resets status + re-enqueues, server-side). */
export async function reanalyzeEntry(entryId: string): Promise<void> {
  await ensureSupabaseAuth();
  const { error } = await supabase.rpc('reanalyze_entry', { p_entry_id: entryId });
  if (error) throw error;
}

/**
 * Subscribe to live status changes for one entry (replaces the Firestore
 * onSnapshot used for pipeline progress). Resolves to an unsubscribe function.
 */
export async function subscribeEntryStatus(
  entryId: string,
  onChange: (entry: EntryRow) => void,
  onError?: (reason: string) => void,
): Promise<() => void> {
  // Ensure a session (and respect the USE_SUPABASE flag-gate) before the
  // realtime channel subscribes, so RLS doesn't silently drop updates.
  await ensureSupabaseAuth();
  const channel = supabase
    .channel(`entry:${entryId}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'entries', filter: `id=eq.${entryId}` },
      (payload) => onChange(payload.new as EntryRow),
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        console.warn(`subscribeEntryStatus: channel ${status} for entry ${entryId}`);
        onError?.(status);
      }
    });
  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Current row for one entry — used to seed status before realtime delivers UPDATEs. */
export async function getEntryStatus(entryId: string): Promise<EntryRow | null> {
  await ensureSupabaseAuth();
  const { data, error } = await supabase
    .from('entries')
    .select('id,transcript,cleaned_transcript,status,analysis_error,mood_primary,themes,summary,created_at,updated_at')
    .eq('id', entryId)
    .maybeSingle();
  if (error) throw error;
  return (data as EntryRow | null) ?? null;
}
