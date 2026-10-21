/** Live entry status and prompt changes over Supabase Realtime. Split out of journal.ts (GOO-743); import from './journal'. */
import { supabase, requireSupabaseSession } from './config';
import { fromPostgrestError } from '../utils/errors';
import { type EntryRow } from './mappers';
import { loadEntryRowFromVault } from './journalEntryFeed';
import { vaultReadsOn } from '../vault/vaultClient';

/**
 * One subscription's handler for a change notice (GOO-1034): it hands on the payload's own row
 * while the app reads PostgREST, else the vault's opened copy, since the payload carries the
 * table's plaintext columns, which a sealed-only value leaves null. The notice is then a ping,
 * and the vault the read; a row the vault no longer has (deleted meanwhile) is dropped, and a
 * failed refetch goes to onError.
 *
 * Each notice starts its own vault read, and reads finish in any order. A read a later notice
 * overtook is dropped, outcome and all: the later read began after the later write, so its row is
 * at least as new. Otherwise a stage before `enriched` could land after it and move the pipeline
 * card backwards, or an older reflection overwrite a newer one.
 */
function entryChangeHandler(
  entryId: string,
  onChange: (entry: EntryRow) => void,
  onError: ((reason: string) => void) | undefined,
): (row: EntryRow) => void {
  let noticesHeard = 0;
  return (row) => {
    if (!vaultReadsOn()) {
      onChange(row);
      return;
    }
    const notice = ++noticesHeard;
    const isLatest = () => notice === noticesHeard;
    void loadEntryRowFromVault(entryId).then(
      (opened) => {
        if (isLatest() && opened) onChange(opened);
      },
      (error: unknown) => {
        if (isLatest()) onError?.(error instanceof Error ? error.message : String(error));
      },
    );
  };
}

/**
 * Subscribe to live status changes for one entry (replaces the Firestore
 * onSnapshot used for pipeline progress). Resolves to an unsubscribe function.
 */
// Monotonic suffix so each subscription gets a UNIQUE channel topic. supabase-js
// caches channels by topic; reusing `entry:<id>` (e.g. a retry / re-mount that
// re-subscribes the same entry before the old channel is torn down) returns the
// already-subscribed channel, and adding a postgres_changes binding to it throws
// "cannot add postgres_changes callbacks ... after subscribe()" and CLOSES it. A
// per-call nonce guarantees a fresh channel every time.
let channelSeq = 0;

export async function subscribeEntryStatus(
  entryId: string,
  onChange: (entry: EntryRow) => void,
  onError?: (reason: string) => void,
): Promise<() => void> {
  // Ensure a session before the
  // realtime channel subscribes, so RLS doesn't silently drop updates.
  await requireSupabaseSession();
  const handle = entryChangeHandler(entryId, onChange, onError);
  const channel = supabase
    .channel(`entry:${entryId}:${++channelSeq}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'entries', filter: `id=eq.${entryId}` },
      (payload) => handle(payload.new as EntryRow),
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

/**
 * Subscribe to changes on the user's prompts. The post-enrichment suggest-prompts
 * worker stage writes prompt rows AFTER an entry is already `enriched`, so a
 * one-shot reload on pipeline completion misses them (GOO-319). Fires `onChange`
 * on any insert/update/delete; the caller reloads the open prompts. RLS scopes
 * the rows to the current user (same as loadPrompts). Resolves to an unsubscribe.
 */
export async function subscribePrompts(
  onChange: () => void,
  onError?: (reason: string) => void,
): Promise<() => void> {
  await requireSupabaseSession();
  const channel = supabase
    .channel(`prompts:${++channelSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'prompts' }, () => onChange())
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        // (Re)connected. Supabase auto-reconnects after a transport drop, but
        // postgres_changes doesn't replay events missed while disconnected — so
        // reload once on every (re)subscribe. This also self-heals after a
        // CHANNEL_ERROR/TIMED_OUT instead of silently stopping prompt sync, and
        // closes the gap between the initial loadAll and this subscription.
        onChange();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        // CLOSED (the unsubscribe status) is intentionally not surfaced.
        console.warn(`subscribePrompts: channel ${status}`);
        onError?.(status);
      }
    });
  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Current row for one entry — used to seed status before realtime delivers UPDATEs, and by the
 * pipeline and reflection watchers' polls. With the vault on it is the vault's opened copy
 * (GOO-1034): the direct select reads the plaintext `reflection`, which a sealed-only reflection
 * leaves null, so the seed and every poll would read "no reflection yet" for ever.
 */
export async function getEntryStatus(entryId: string): Promise<EntryRow | null> {
  await requireSupabaseSession();
  if (vaultReadsOn()) return loadEntryRowFromVault(entryId);
  const { data, error } = await supabase
    .from('entries')
    .select('id,transcript,cleaned_transcript,status,analysis_error,title,mood_primary,themes,summary,reflection,created_at,updated_at')
    .eq('id', entryId)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return (data as EntryRow | null) ?? null;
}
