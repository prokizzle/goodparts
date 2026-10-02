/** Entries: submitting takes (text and audio), the entry-audio upload, listing entries, reanalyzing. Split out of journal.ts (GOO-743); import from './journal'. */
import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { SESSION_MISMATCH, withExpectedCaller } from './expectedCaller';
import { letterRpcArgs } from './letterRpcArgs';
import { isMissingLetterColumnError, isMissingRpcError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
import { rowToEntry, type EntryRow } from './mappers';
import type { JournalEntry } from '../data/model';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import type { UnsentLetterAddressee } from '../services/unsentLetterAddressee';

/** What a submit may carry beyond its positional arguments. */
export interface SubmitEntryOptions {
  /**
   * Who the take is addressed to when it is an unsent letter (GOO-786). Present, the submit goes
   * to the letter RPC; absent or null, the request is exactly what it was before letters existed.
   */
  addressee?: UnsentLetterAddressee | null;
}

type RpcResult = { data: unknown; error: { message: string; code?: string | null } | null };

/**
 * Send a letter take through its letter RPC, and fall back to the plain one when the database has
 * not run the letter migration yet (PGRST202/42883): the take is saved, as a plain take, rather
 * than failed over metadata. The migration applies on merge, so the window is minutes.
 */
async function withLetterFallback(
  flow: string,
  letter: () => PromiseLike<RpcResult>,
  plain: () => PromiseLike<RpcResult>,
): Promise<RpcResult> {
  const first = await letter();
  if (!first.error || !isMissingRpcError(first.error)) return first;
  Sentry.addBreadcrumb({
    category: 'submit',
    level: 'warning',
    message: 'letter RPC missing; saving the take without its addressee',
    data: { flow, code: first.error.code },
  });
  return plain();
}
/** Server-side admit: gate + atomic create + enqueue. Returns the new entry id. */
export async function submitEntry(
  transcript: string,
  audioDuration?: number,
  promptId?: string | null,
  /**
   * Idempotency key. `${jobId}-${createdAt}` from the persisted transcription job, so a
   * Retry of the same take sends the identical value and the server returns the entry it
   * already admitted rather than creating a second one
   * (20260729000001_submit_entry_idempotent_key).
   *
   * The 45s timeout below is a bare Promise.race with no AbortController: it cannot
   * cancel the RPC and cannot learn whether the server committed, so the client can never
   * decide this on its own — the key is what makes the retry resolvable at all.
   */
  clientKey?: string,
  /** What this entry was a reflection on — stored as entries.subject_kind/subject_id
   *  (20260808000002_entry_subject_reference). Null/omitted for a free take. */
  subject?: ReflectSubjectRef | null,
  /** The account this take was recorded under. The server rejects the call with
   *  `session_mismatch` if the request arrives under a different one (GOO-557). */
  expectedUid?: string | null,
  options?: SubmitEntryOptions,
): Promise<string> {
  const trimmed = transcript.trim();
  if (trimmed.length === 0) throw new Error('Cannot submit an empty entry');
  await requireSupabaseSession();
  // Answering a prompt: the RPC stores entries.prompt_id and flips the prompt to
  // 'answered' (retires it from suggest-prompts); the worker uses it as analysis
  // context. Omitted/null = a plain, prompt-less entry.
  // p_client_key is omitted entirely when absent rather than sent as null. p_client_key
  // has NO default, deliberately, so omitting the property is what selects the 3-arg
  // form — the pre-key behaviour, and the only form an old database would have.
  //
  // The subject columns landed on the 6-arg signature, whose p_client_key still has no
  // default. So sending a subject WITHOUT a client key would match neither overload —
  // the 3-arg form has no subject parameters and the 6-arg form would be missing a
  // required one — and Postgres would reject the call outright. When there is a subject
  // to store, send p_client_key explicitly (null is fine; the server treats an empty key
  // as "no idempotency key" exactly as an omitted one) so the 6-arg form is selected.
  const plain = () => withExpectedCaller(
    supabase.rpc('submit_entry', {
      p_transcript: trimmed,
      p_audio_duration: audioDuration ?? null,
      p_prompt_id: promptId ?? null,
      ...(clientKey ? { p_client_key: clientKey } : {}),
      ...(subject
        ? { p_client_key: clientKey ?? null, p_subject_kind: subject.kind, p_subject_id: subject.id }
        : {}),
    }),
    expectedUid,
  );
  // A letter (GOO-786) goes to submit_letter_entry, which has one signature and no overloads:
  // every argument up to the letter's is sent by name, nulls included.
  const addressee = options?.addressee;
  const { data, error } = addressee
    ? await withLetterFallback('submitEntry', () => withExpectedCaller(
      supabase.rpc('submit_letter_entry', {
        p_transcript: trimmed,
        p_audio_duration: audioDuration ?? null,
        p_prompt_id: promptId ?? null,
        p_client_key: clientKey ?? null,
        p_subject_kind: subject?.kind ?? null,
        p_subject_id: subject?.id ?? null,
        ...letterRpcArgs(addressee),
      }),
      expectedUid,
    ), plain)
    : await plain();
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('submit_entry returned an unexpected response');
  }
  return data;
}

/** A signed upload target for one `entry-audio` object: where to PUT the file
 *  bytes (`signedUrl`) and the resulting object path (`path`) to hand to
 *  `submitAudioEntry`. Returned by {@link createEntryAudioUploadUrl}. */
export interface EntryAudioUploadTarget {
  path: string;
  signedUrl: string;
}

/**
 * Mint a signed upload URL for a recording's WAV in the private `entry-audio`
 * bucket ahead of an audio-first submit, instead of handing this module the
 * file's bytes: a 30-minute take is up to ~57 MB, and reading + base64-decoding
 * that into the JS heap just to hand it to `supabase-js` would risk an OOM on
 * exactly the long recordings this feature exists to support. The caller
 * (recording.ts) uploads the LOCAL FILE directly to the returned `signedUrl`
 * via `expo-file-system`'s `uploadAsync`, which streams from disk on the
 * native side and never materializes the file in JS.
 *
 * `objectKey` MUST be unique per submission but IDENTICAL across a retry of
 * the same job — callers should derive it via
 * `transcriptionQueue.storageObjectKey(job)` (jobId alone collides across app
 * restarts; see that helper's doc for why). This function does not
 * synthesize a key itself: it stays a thin Storage wrapper so the
 * collision-safety logic lives in one pure, unit-tested place.
 *
 * `upsert: true` is passed to `createSignedUploadUrl` (not to the later PUT —
 * per supabase-js's docs the upsert option only takes effect at mint time for
 * the signed-URL flow) so a retry of the same job, which re-derives the SAME
 * objectKey, overwrites the earlier attempt's object cleanly instead of the
 * mint (or the later upload) failing on a conflict.
 *
 * Minting requires only INSERT on `storage.objects` under the RLS policy
 * scoping writes to the caller's own `{uid}/…` prefix — the same policy the
 * previous direct-upload path relied on — so the per-user prefix enforcement
 * is unchanged.
 */
export async function createEntryAudioUploadUrl(
  objectKey: string,
  /**
   * The account that recorded the take. When given, the upload is refused unless the live
   * session IS that account (GOO-557). Without this, a job drained after an account switch
   * would mint under the new account's prefix and upload the previous account's audio there
   * before submit_audio_entry could refuse it — and the new account can read its own prefix.
   */
  ownerUid?: string | null,
): Promise<EntryAudioUploadTarget> {
  // The path's uid still comes from the session, never from the caller: a caller-supplied uid
  // that disagreed with the session would only surface as an opaque RLS 403. The owner is used
  // as an ASSERTION instead — checked before anything is minted, so a mismatch uploads nothing.
  const uid = await requireSupabaseSession();
  if (ownerUid && ownerUid !== uid) {
    // Same message the server raises, so callers treat it identically: not reported, and the
    // job is retained for its own account.
    throw Object.assign(new Error(SESSION_MISMATCH), { code: '28000' });
  }
  const path = `${uid}/${objectKey}.wav`;
  const { data, error } = await supabase.storage
    .from('entry-audio')
    .createSignedUploadUrl(path, { upsert: true });
  if (error) throw fromPostgrestError(error);
  // Validate the payload rather than trusting it, like the other wrappers here.
  // supabase-js types `data` as non-null once `error` is null, but a `{ data:
  // null, error: null }` or reshaped response would otherwise surface as a bare
  // "cannot read property of null" from deep inside the upload path.
  if (typeof data?.signedUrl !== 'string' || data.signedUrl.length === 0) {
    throw new Error('createSignedUploadUrl returned an unexpected response');
  }
  return { path, signedUrl: data.signedUrl };
}

/**
 * Remove an `entry-audio` object that no entry ended up claiming — the cleanup
 * counterpart to {@link createEntryAudioUploadUrl}.
 *
 * The bucket is transient by design: the worker deletes each object as soon as
 * it has handed the audio to the transcription provider. That contract only
 * covers objects an entry actually references, so when the upload succeeds but
 * the following `submit_audio_entry` admit fails in a way that proves no entry
 * was created, nothing server-side will ever collect the object. The caller
 * deletes it here instead, best-effort — a retry of the same job re-uploads to
 * the SAME key (see `transcriptionQueue.storageObjectKey`), so removing it is
 * safe and never strands a pending retry.
 *
 * Callers MUST gate this on `services/audioCleanupPolicy.shouldDiscardUploadedAudio`.
 * A timeout or dropped connection does NOT prove the admit failed — the RPC can
 * still commit after the client gives up — and deleting there would strand a
 * real entry on audio that no longer exists.
 *
 * Rejects on a Storage error like the other wrappers in this file; callers on a
 * cleanup path are responsible for swallowing that so it can't displace the
 * original failure.
 */
export async function deleteEntryAudio(path: string): Promise<void> {
  // Trim once and use the trimmed value: validating one string and sending a
  // different one would let stray whitespace pass the guard and then fail as an
  // opaque Storage "not found".
  const objectPath = path.trim();
  if (objectPath.length === 0) throw new Error('Cannot delete without a storage path');
  await requireSupabaseSession();
  const { error } = await supabase.storage.from('entry-audio').remove([objectPath]);
  if (error) throw fromPostgrestError(error);
}

/** Admit an audio-first entry: the server transcribes the uploaded WAV async
 *  and streams status via Realtime. Returns the new entry id. */
export async function submitAudioEntry(
  storagePath: string,
  audioDuration?: number,
  promptId?: string | null,
  subject?: ReflectSubjectRef | null,
  /** The account this upload belongs to; see submitEntry (GOO-557). */
  expectedUid?: string | null,
  options?: SubmitEntryOptions,
): Promise<string> {
  // Submit the trimmed value, matching submitEntry's handling of the transcript
  // — validating one string and sending another would let stray whitespace pass
  // the guard and then trip the server's own path-ownership check.
  const objectPath = storagePath.trim();
  if (objectPath.length === 0) {
    throw new Error('Cannot submit an entry without a storage path');
  }
  await requireSupabaseSession();
  // Every parameter after p_storage_path has a default here, so unlike submit_entry
  // there is only one overload and adding the subject cannot change which one is called.
  const plain = () => withExpectedCaller(
    supabase.rpc('submit_audio_entry', {
      p_storage_path: objectPath,
      p_audio_duration: audioDuration ?? null,
      p_prompt_id: promptId ?? null,
      ...(subject ? { p_subject_kind: subject.kind, p_subject_id: subject.id } : {}),
    }),
    expectedUid,
  );
  const addressee = options?.addressee;
  const { data, error } = addressee
    ? await withLetterFallback('submitAudioEntry', () => withExpectedCaller(
      supabase.rpc('submit_audio_letter_entry', {
        p_storage_path: objectPath,
        p_audio_duration: audioDuration ?? null,
        p_prompt_id: promptId ?? null,
        p_subject_kind: subject?.kind ?? null,
        p_subject_id: subject?.id ?? null,
        ...letterRpcArgs(addressee),
      }),
      expectedUid,
    ), plain)
    : await plain();
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('submit_audio_entry returned an unexpected response');
  }
  return data;
}

// entry_parts(parts(...)) embeds each entry's part roles so the role filter pills
// can match paged-in entries (GOO-311). supabase-js infers the to-one `parts`
// embed as an array; PostgREST returns a single object at runtime (entry_parts →
// parts is many-to-one), which EntryRow models — hence the cast-through-unknown.
// subject_kind/subject_id (GOO-375, 2026-08) predate the letter columns, so the fallback reads
// them too. Home retires the day's part or person card answered today from them (GOO-910).
const LEGACY_ENTRIES_SELECT =
  'id,transcript,cleaned_transcript,status,analysis_error,title,mood_primary,themes,summary,reflection,created_at,updated_at,subject_kind,subject_id,entry_parts(parts(role_category,name))';
/** The unsent letter's addressee (GOO-787), so the feed and entry detail can show it. */
const ENTRIES_SELECT = `${LEGACY_ENTRIES_SELECT},letter_kind,letter_part_id,letter_person_id,letter_addressee_name`;

type EntriesSelect = (columns: string) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;

/**
 * Reads entries with the letter columns, and again without them only while the database has not
 * run the letter migration (isMissingLetterColumnError): the journal still loads, with no letter
 * shown. Every other error surfaces.
 */
async function selectEntriesWithLetterFallback(select: EntriesSelect): Promise<JournalEntry[]> {
  let { data, error } = await select(ENTRIES_SELECT);
  if (error && isMissingLetterColumnError(error)) ({ data, error } = await select(LEGACY_ENTRIES_SELECT));
  if (error) throw fromPostgrestError(error);
  return (data as unknown as EntryRow[]).map(rowToEntry);
}

export async function loadEntries(limit = 50): Promise<JournalEntry[]> {
  await requireSupabaseSession();
  return selectEntriesWithLetterFallback((columns) =>
    supabase
      .from('entries')
      .select(columns)
      .order('created_at', { ascending: false })
      .limit(limit),
  );
}

/** Next page for the feed's infinite scroll: entries strictly older than the
 *  cursor (the last loaded entry's created_at ISO string), newest-first. Cursor
 *  paging is insert-safe — a new entry added while scrolling can't shift the
 *  window the way an offset would. */
export async function loadMoreEntries(beforeCreatedAt: string, limit = 20): Promise<JournalEntry[]> {
  await requireSupabaseSession();
  return selectEntriesWithLetterFallback((columns) =>
    supabase
      .from('entries')
      .select(columns)
      .lt('created_at', beforeCreatedAt)
      .order('created_at', { ascending: false })
      .limit(limit),
  );
}

/** Re-run the pipeline for an existing entry (resets status + re-enqueues, server-side). */
export async function reanalyzeEntry(entryId: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.rpc('reanalyze_entry', { p_entry_id: entryId });
  if (error) throw fromPostgrestError(error);
}
