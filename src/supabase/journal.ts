import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { SESSION_MISMATCH, withExpectedCaller } from './expectedCaller';
import { isMissingEmbedError, isMissingInsightDetailColumnError, isMissingRpcError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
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
import type { ReflectSubjectRef } from '../data/reflectSubject';
import type { ProcessingWithdrawal, WithdrawalScope } from '../services/processingWithdrawalState';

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
  const { data, error } = await withExpectedCaller(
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
  const { data, error } = await withExpectedCaller(
    supabase.rpc('submit_audio_entry', {
      p_storage_path: objectPath,
      p_audio_duration: audioDuration ?? null,
      p_prompt_id: promptId ?? null,
      ...(subject ? { p_subject_kind: subject.kind, p_subject_id: subject.id } : {}),
    }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('submit_audio_entry returned an unexpected response');
  }
  return data;
}

/**
 * Fire the onboarding prompt seed: the backend RPC claims the seed (idempotent
 * via profiles.prompts_seeded_at) and enqueues a job whose worker stage writes a
 * few personalized `reflect` prompts. Fire-and-forget from the caller's side —
 * the seeded prompts surface on a later prompt load; client templating covers the
 * gap meanwhile. The RPC no-ops server-side for already-seeded / returning users.
 */
/**
 * Claim this device's push token for the signed-in user.
 *
 * The RPC derives the owner from `auth.uid()` — the token is the only argument that
 * matters, and a caller cannot register one against somebody else. Keyed on the token
 * server-side, so signing in as a different account on the same install re-points the
 * row rather than leaving one behind that would send this user's completions to the
 * previous one.
 */
export async function registerPushToken(token: string, platform: 'ios' | 'android'): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.rpc('register_push_token', {
    p_token: token,
    p_platform: platform,
  });
  if (error) throw fromPostgrestError(error);
}

/**
 * Claim a Live Activity push token for the signed-in user (GOO-355).
 *
 * Distinct from {@link registerPushToken}, which addresses the DEVICE and lives until
 * uninstall. This addresses one CARD and dies with it, so rows are expected to pile up
 * and be cleaned by the RPC's own age sweep and by the worker pruning what APNs rejects.
 *
 * Like the device token, the owner comes from `auth.uid()` — there is nothing here a
 * caller could point at that is not already theirs.
 */
export async function registerLiveActivityToken(token: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.rpc('register_live_activity_token', { p_token: token });
  if (error) throw fromPostgrestError(error);
}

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

/** The current user's trial usage + subscription state (own row via RLS). */
export async function loadProfile(): Promise<{ trialEntriesUsed: number; subscriptionStatus: string | null }> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('profiles')
    .select('trial_entries_used,subscription_status')
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  const row = data as { trial_entries_used: number | null; subscription_status: string | null } | null;
  return {
    trialEntriesUsed: typeof row?.trial_entries_used === 'number' ? row.trial_entries_used : 0,
    subscriptionStatus: row?.subscription_status ?? null,
  };
}

// entry_parts(parts(...)) embeds each entry's part roles so the role filter pills
// can match paged-in entries (GOO-311). supabase-js infers the to-one `parts`
// embed as an array; PostgREST returns a single object at runtime (entry_parts →
// parts is many-to-one), which EntryRow models — hence the cast-through-unknown.
const ENTRIES_SELECT =
  'id,transcript,cleaned_transcript,status,analysis_error,title,mood_primary,themes,summary,created_at,updated_at,entry_parts(parts(role_category,name))';

export async function loadEntries(limit = 50): Promise<JournalEntry[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entries')
    .select(ENTRIES_SELECT)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as unknown as EntryRow[]).map(rowToEntry);
}

/** Next page for the feed's infinite scroll: entries strictly older than the
 *  cursor (the last loaded entry's created_at ISO string), newest-first. Cursor
 *  paging is insert-safe — a new entry added while scrolling can't shift the
 *  window the way an offset would. */
export async function loadMoreEntries(beforeCreatedAt: string, limit = 20): Promise<JournalEntry[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entries')
    .select(ENTRIES_SELECT)
    .lt('created_at', beforeCreatedAt)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as unknown as EntryRow[]).map(rowToEntry);
}

export async function loadParts(limit = 200): Promise<Part[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('parts')
    .select('id,name,canonical_name,role_category,description,summary,frequency,color,first_seen,last_seen')
    .order('frequency', { ascending: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as PartRow[]).map(rowToPart);
}

export async function loadMentions(limit = 200): Promise<Mention[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('persons')
    .select('id,name,canonical_name,relationship,kind,valence,frequency,summary,first_mentioned,last_mentioned')
    .order('frequency', { ascending: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as PersonRow[]).map(rowToMention);
}

const INSIGHT_COLUMNS =
  'id,type,title,body,detail_body,icon,accent_color,priority,is_read,created_at,expires_at';
const LEGACY_INSIGHT_COLUMNS =
  'id,type,title,body,icon,accent_color,priority,is_read,created_at,expires_at';

// insight_entries carries the evidence behind each claim. Embedded rather than
// fetched per-insight so opening the tab stays one round trip; the join is tiny
// (at most a handful of rows per insight) and RLS scopes both sides to the owner.
const INSIGHT_EVIDENCE_EMBED = 'insight_entries(entries(id,title,summary,created_at))';
const INSIGHT_PARTS_EMBED = 'insight_parts(parts(id,name,role_category))';
const INSIGHT_SELECT = `${INSIGHT_COLUMNS},${INSIGHT_EVIDENCE_EMBED},${INSIGHT_PARTS_EMBED}`;
const LEGACY_INSIGHT_SELECT = `${LEGACY_INSIGHT_COLUMNS},${INSIGHT_EVIDENCE_EMBED}`;

export async function loadInsights(limit = 20): Promise<Insight[]> {
  await requireSupabaseSession();
  const nowIso = new Date().toISOString();
  const select = (columns: string) =>
    supabase
      .from('insights')
      .select(columns)
      // Filter expiry server-side so `limit` counts active rows, not expired ones.
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .order('created_at', { ascending: false })
      .limit(limit);

  let { data, error } = await select(INSIGHT_SELECT);
  let legacyColumns = false;

  if (error && isMissingInsightDetailColumnError(error)) {
    legacyColumns = true;
    ({ data, error } = await select(LEGACY_INSIGHT_SELECT));
  }

  // The client and the schema ship from different repos, so this reader can be
  // ahead of the database. PostgREST rejects the WHOLE select when it cannot
  // resolve an embed (PGRST200) rather than returning the columns it could, so
  // an undeployed join table takes the entire insights read down with it — and
  // via Promise.all in journalStore.initialize, the entries/parts/mentions read
  // with it. Retry without the evidence join instead: insights render, the
  // evidence block is already conditional on a non-empty array, and it starts
  // appearing on its own once the migration lands. No cross-repo coordination.
  if (error && isMissingEmbedError(error)) {
    ({ data, error } = await select(legacyColumns ? LEGACY_INSIGHT_COLUMNS : INSIGHT_COLUMNS));
  }
  if (error) throw fromPostgrestError(error);
  // isInsightActive guards the edge where expiry passes between query and render.
  // `as unknown as` for the same reason as the entry loaders above: supabase-js cannot
  // type an embedded relation from a runtime select string.
  return (data as unknown as InsightRow[]).filter((r) => isInsightActive(r)).map(rowToInsight);
}

/** One insight for a detail route that was opened outside the cached top 20. */
export async function loadInsight(insightId: string): Promise<Insight | null> {
  await requireSupabaseSession();
  const select = (columns: string) =>
    supabase.from('insights').select(columns).eq('id', insightId).maybeSingle();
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

/** The per-entry parts (entry_parts join rows) for a single entry. */
export async function loadEntryParts(
  entryId: string,
): Promise<
  { partId: string; name: string; roleCategory: string; quote: string | null; sentiment: number | null }[]
> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entry_parts')
    .select('part_id,name,role_category,quote,sentiment')
    .eq('entry_id', entryId);
  if (error) throw fromPostgrestError(error);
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

/**
 * The per-entry persons/places mentioned (entry_persons join rows) for one entry.
 *
 * The name is read from the joined `persons` row, NOT from `entry_persons.name` (GOO-372).
 * Both columns hold a name and only one of them owns it: `rename_person` updates `persons`,
 * so a mention renamed after the entry was analysed kept rendering its old spelling here —
 * the "I renamed Kit to Kit and it still says Kit" report.
 *
 * Preferring the join rather than cascading the rename into `entry_persons` is deliberate.
 * A cascade fixes the rows it reaches at the moment it runs; reading through to the owner
 * cannot drift at all, needs no backfill, and repairs every rename already made.
 *
 * The row's own name stays as the fallback, and is not dead code: `person_id` is nullable
 * for a mention the pipeline detected but never reconciled to a person, and that row's name
 * is the only name it has.
 */
export async function loadEntryPersons(
  entryId: string,
): Promise<{ personId: string | null; name: string; context: string | null }[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entry_persons')
    .select('person_id,name,context,persons(name)')
    .eq('entry_id', entryId);
  if (error) throw fromPostgrestError(error);
  return (
    data as {
      person_id: string | null;
      name: string;
      context: string | null;
      // PostgREST returns an embedded to-one relation as an object, but types it as an
      // array under some generation paths; accept both rather than trusting one shape.
      persons: { name: string | null } | { name: string | null }[] | null;
    }[]
  ).map((r) => {
    const joined = Array.isArray(r.persons) ? r.persons[0] : r.persons;
    return {
      personId: r.person_id,
      name: joined?.name ?? r.name,
      context: r.context ?? null,
    };
  });
}

/**
 * Most recent entries where a given part surfaced (reverse entry_parts lookup).
 *
 * `stance` (GOO-377) is how the user was relating to the part in that entry, and is
 * carried through RAW as `string | null`: it is not narrowed to the five-value
 * vocabulary here, and it is not coerced here either. `partStanceLabel` — which is
 * held at 100% coverage, unlike this file — is the single place a value becomes
 * displayable, so an unrecognised one degrades in exactly one place. It is nullable
 * for almost every row that exists: the column post-dates them and is never
 * back-filled.
 *
 * Selecting the column requires the migration that adds it (feeling-mindful-supabase)
 * to be live — PostgREST 42703s the whole select on an unknown column, which the
 * store turns into an empty appearance list, so the DB change must ship first.
 * It has: feeling-mindful-supabase#127 merged and `entry_parts.stance` is present in
 * production, verified before this file started selecting it. There is deliberately no
 * retry-without-stance fallback — the ordering constraint is real but already met, and
 * a compensating path for a state that no longer exists would be a branch nothing can
 * reach, in a repo whose coverage gate is 100% on branches.
 */
export async function loadPartAppearances(
  partId: string,
  limit = 100,
): Promise<
  { entryId: string; quote: string | null; sentiment: number | null; stance: string | null; createdAt: string | null }[]
> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entry_parts')
    .select('entry_id,quote,sentiment,stance,created_at')
    .eq('part_id', partId)
    // nullsFirst:false — Postgres puts NULLs first on DESC by default.
    .order('created_at', { ascending: false, nullsFirst: false })
    // Bound the result — a frequent part could otherwise pull thousands of rows
    // into a non-virtualized ScrollView.
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (
    data as {
      entry_id: string | null;
      quote: string | null;
      sentiment: number | null;
      stance: string | null;
      created_at: string | null;
    }[]
  )
    .filter(
      (
        r,
      ): r is {
        entry_id: string;
        quote: string | null;
        sentiment: number | null;
        stance: string | null;
        created_at: string | null;
      } => r.entry_id != null,
    )
    .map((r) => ({
      entryId: r.entry_id,
      quote: r.quote ?? null,
      sentiment: typeof r.sentiment === 'number' ? r.sentiment : null,
      // Raw, uncoerced: `partStanceLabel` is the one place an unrecognised value
      // is dropped, so there is one rule and no chance of two disagreeing.
      stance: typeof r.stance === 'string' ? r.stance : null,
      createdAt: r.created_at ?? null,
    }));
}

/** Fetch one part by id — fallback when it isn't in the cached top-N parts list. */
export async function loadPart(partId: string): Promise<Part | null> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('parts')
    .select('id,name,canonical_name,role_category,description,summary,frequency,color,first_seen,last_seen')
    .eq('id', partId)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return data ? rowToPart(data as PartRow) : null;
}

/** Most recent entries where a person/mention came up (reverse entry_persons lookup). */
export async function loadMentionAppearances(
  personId: string,
  limit = 100,
): Promise<{ entryId: string; context: string | null; createdAt: string | null }[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entry_persons')
    .select('entry_id,context,created_at')
    .eq('person_id', personId)
    .order('created_at', { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw fromPostgrestError(error);
  return (data as { entry_id: string | null; context: string | null; created_at: string | null }[])
    .filter((r): r is { entry_id: string; context: string | null; created_at: string | null } => r.entry_id != null)
    .map((r) => ({ entryId: r.entry_id, context: r.context ?? null, createdAt: r.created_at ?? null }));
}

/** Fetch one mention/person by id — fallback when it isn't in the cached top-N list. */
export async function loadMention(personId: string): Promise<Mention | null> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('persons')
    .select('id,name,canonical_name,relationship,kind,valence,frequency,summary,first_mentioned,last_mentioned')
    .eq('id', personId)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return data ? rowToMention(data as PersonRow) : null;
}

/** A part that co-occurs with a person across their entries (GOO-307). */
export interface RelatedPart {
  id: string;
  name: string;
  roleCategory: string;
  color: string | null;
  coOccurrences: number;
}

/** Parts detected in the same entries a person appears in, ranked by shared-entry
 *  count (GOO-307). Owner-scoped via the RPC. Response is normalized defensively. */
export async function loadRelatedParts(personId: string, limit?: number): Promise<RelatedPart[]> {
  await requireSupabaseSession();
  const { data, error } = await supabase.rpc('related_parts_for_mention', {
    p_person_id: personId,
    ...(limit != null ? { p_limit: limit } : {}),
  });
  if (error) throw fromPostgrestError(error);
  return (Array.isArray(data) ? data : [])
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map((r) => ({
      id: typeof r.part_id === 'string' ? r.part_id : '',
      name: typeof r.name === 'string' ? r.name : '',
      // Lower-cased to match the rest of the model (rowToPart / loadEntryParts).
      roleCategory: (typeof r.role_category === 'string' ? r.role_category : 'unknown').toLowerCase(),
      color: typeof r.color === 'string' ? r.color : null,
      coOccurrences: typeof r.co_occurrences === 'number' ? r.co_occurrences : 0,
    }))
    .filter((r) => r.id && r.name);
}

/** Re-run the pipeline for an existing entry (resets status + re-enqueues, server-side). */
export async function reanalyzeEntry(entryId: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.rpc('reanalyze_entry', { p_entry_id: entryId });
  if (error) throw fromPostgrestError(error);
}

/** The caller's withdrawal history; the server remains authoritative over local consent. */
export async function currentProcessingWithdrawals(expectedUid?: string | null): Promise<ProcessingWithdrawal[]> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('current_processing_withdrawals'),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (!Array.isArray(data)) throw new Error('current_processing_withdrawals returned an unexpected response');
  return data
    .filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    .flatMap((row) => {
      const scope = row.scope;
      if (scope !== 'collection' && scope !== 'optional_sharing') return [];
      if (typeof row.requested_at !== 'string' || (row.effective_at !== null && typeof row.effective_at !== 'string')) return [];
      return [{
        scope,
        requestedAt: row.requested_at,
        requestedBy: typeof row.requested_by === 'string' ? row.requested_by : 'unknown',
        effectiveAt: row.effective_at,
        reinstatedAt: typeof row.reinstated_at === 'string' ? row.reinstated_at : null,
      }];
    });
}

/**
 * One row of either withdrawal RPC, normalized into an ACTIVE episode.
 *
 * Shared by the primary read and the compatibility fallback on purpose: two hand-written
 * mappings would be two chances for the two paths to disagree about what counts as an
 * episode, which is the failure a privacy gate can least afford.
 *
 * A row this build cannot READ throws, rather than being dropped. What comes back from here
 * decides whether a take's audio goes to the cloud (`hasCloudConsentForTake`), so a dropped
 * row is not an absence — it is the verdict "no withdrawal", inferred from a response this
 * code just proved it could not parse, and it is the one verdict that resumes collecting. A
 * schema-mismatched answer such as `[{}]` has to reach the caller the way a failed read does:
 * as a lookup that could not be completed. Every caller already fails closed on that.
 *
 * A row that IS readable but names a scope this build does not know is the one case that is
 * still dropped, and that line is a real distinction rather than a hedge:
 *
 *   it cannot change the answer — every caller asks about a NAMED scope
 *     (`activeProcessingWithdrawal(rows, 'collection')`), so a row that is legibly some OTHER
 *     scope never contributed to that answer and dropping it does not move it. A row whose
 *     scope cannot be read is the opposite case: it MIGHT be the scope being asked about,
 *     which is exactly why it throws.
 *   refusing would be the outage, not the safeguard — the app ships independently of the
 *     backend (root CLAUDE.md, "What the fold did NOT change"), so a migration that adds a
 *     third scope reaches databases this bundle is still reading. Throwing on it would park
 *     every cloud take and blank the privacy screen for every account holding one, which is
 *     the same failure the missing-RPC fallback below exists to avoid.
 *
 * Not reported, unlike that fallback: a missing RPC is a deploy window that should close, so
 * seeing each occurrence is how it gets removed. An unrecognized scope is the steady state of
 * an old bundle, and reporting it on every read of every affected account would be noise.
 */
function toActiveWithdrawal(rpc: string, row: unknown): ProcessingWithdrawal[] {
  if (typeof row !== 'object' || row === null) throw unreadableWithdrawalRow(rpc);
  const r = row as Record<string, unknown>;
  if (typeof r.scope !== 'string' || typeof r.requested_at !== 'string') throw unreadableWithdrawalRow(rpc);
  if (r.scope !== 'collection' && r.scope !== 'optional_sharing') return [];
  return [{
    scope: r.scope,
    requestedAt: r.requested_at,
    requestedBy: typeof r.requested_by === 'string' ? r.requested_by : 'unknown',
    effectiveAt: typeof r.effective_at === 'string' ? r.effective_at : null,
    reinstatedAt: null,
  }];
}

/** Same class of refusal as the non-array checks, one level in: the answer is unverifiable. */
function unreadableWithdrawalRow(rpc: string): Error {
  return new Error(`${rpc} returned a row this build cannot read`);
}

/**
 * The most active episodes the fallback will accept as a COMPLETE answer.
 *
 * `processing_withdrawals` carries a partial unique index on `(user_id, scope) where
 * reinstated_at is null` (20260920000020), so an account has at most one active episode per
 * scope — two in all. PostgREST truncates any response at `db-max-rows`
 * (backend/supabase/config.toml sets `max_rows = 1000`) and says nothing about having done
 * so, which makes a full page indistinguishable from a page that merely ran out of rows.
 * Bounding the request far below that cap turns the ambiguity into an assertion that can
 * actually fail: an answer that fills this is a database that is not the shape this code
 * believes in, and a gate must refuse rather than guess.
 */
const ACTIVE_WITHDRAWAL_FALLBACK_LIMIT = 8;

/** The rejection shape journal.ts already uses for a caller/session disagreement. */
function sessionMismatch(): Error {
  return Object.assign(new Error(SESSION_MISMATCH), { code: '28000' });
}

/**
 * The session this fallback is allowed to read under, asserted rather than assumed.
 *
 * `current_processing_withdrawals()` takes its account from `auth.uid()` and — unlike
 * `active_processing_withdrawals(uuid)` — never calls `assert_expected_caller`, so the
 * expected-UID header this client sends is NOT enforced on this path. Only the client can
 * close that: if a sign-in completes around this read, the rows describe the replacement
 * account, and answering a gate about one account with another account's rows is wrong in
 * both directions. Asked before the read so nothing is sent under the wrong session, and
 * again after it because that is the window the read itself occupies.
 */
async function assertFallbackCaller(
  expectedUid: string | null | undefined,
  pinnedUid: string | null,
): Promise<string> {
  const uid = await requireSupabaseSession();
  if (expectedUid && uid !== expectedUid) throw sessionMismatch();
  if (pinnedUid !== null && uid !== pinnedUid) throw sessionMismatch();
  return uid;
}

/**
 * Active episodes read off the OLDER `current_processing_withdrawals`, for a database that
 * does not have `active_processing_withdrawals(uuid)` yet.
 *
 * That RPC returns HISTORY, which is why this cannot be the naive "read it and filter".
 * Three things have to hold before its answer may be treated as "these are the active
 * episodes for this account", and each one throws when it does not:
 *
 *   the right account   — see {@link assertFallbackCaller}.
 *   active, not history — `reinstated_at is null` is pushed to the SERVER. Filtering on the
 *                         client filters what survived the response cap, and the live
 *                         episode is the OLDEST row of an account with a long history, so
 *                         it is exactly the one `order by requested_at desc` drops first.
 *                         A returned row that is reinstated anyway means the filter did not
 *                         apply, so what came back is history and cannot be read as active.
 *   complete, not a page — see {@link ACTIVE_WITHDRAWAL_FALLBACK_LIMIT}.
 */
async function activeWithdrawalsFromHistory(expectedUid?: string | null): Promise<ProcessingWithdrawal[]> {
  const pinned = await assertFallbackCaller(expectedUid, null);
  const { data, error } = await withExpectedCaller(
    supabase
      .rpc('current_processing_withdrawals')
      .is('reinstated_at', null)
      .limit(ACTIVE_WITHDRAWAL_FALLBACK_LIMIT),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (!Array.isArray(data)) throw new Error('current_processing_withdrawals returned an unexpected response');
  if (data.length >= ACTIVE_WITHDRAWAL_FALLBACK_LIMIT) {
    throw new Error('current_processing_withdrawals returned a possibly truncated answer');
  }
  if (data.some((row) => typeof row === 'object' && row !== null && (row as { reinstated_at?: unknown }).reinstated_at != null)) {
    throw new Error('current_processing_withdrawals ignored the active-episode filter');
  }
  await assertFallbackCaller(expectedUid, pinned);
  return data.flatMap((row) => toActiveWithdrawal('current_processing_withdrawals', row));
}

/**
 * Active episodes only; used by processing gates where history pagination is unsafe.
 *
 * A lookup failure throws, and every caller fails closed on it: answering "not withdrawn"
 * when the read failed would keep collecting.
 *
 * The one exception is the function not being there at all. `active_processing_withdrawals`
 * is created by this change's own migration, and the app ships independently of the backend
 * (root CLAUDE.md, "What the fold did NOT change") -- an OTA reaching devices ahead of the
 * migration, or an install still on this bundle after a rollback, would otherwise throw here
 * on every call: `hasCloudConsentForTake` parks every cloud transcription and the privacy
 * controls cannot render at all. That is an outage, not a safeguard.
 *
 * The fallback asks the older `current_processing_withdrawals`, which has existed since
 * 20260920000020. Answering the empty list instead would be fail-OPEN on a privacy gate:
 * `processing_withdrawals` rows predate this migration, so a withdrawal really can be active
 * on a database that lacks the new RPC, and claiming otherwise would resume collecting for
 * exactly the account that asked us to stop.
 *
 * But an older RPC is not automatically a weaker one that we accept because it is all there
 * is. `current_processing_withdrawals` answers a DIFFERENT question — capped history, taken
 * from `auth.uid()` with no `assert_expected_caller` — and its answer only becomes an answer
 * to THIS question under the conditions {@link activeWithdrawalsFromHistory} enforces. Where
 * they do not hold it throws, like any other failed lookup, and every caller fails closed.
 * "The RPC is missing" never resolves to "not withdrawn", and neither does a read this code
 * cannot show to be complete, nor a row it cannot read ({@link toActiveWithdrawal}).
 *
 * Reported on every occurrence rather than counted quietly: a compatibility path nobody can
 * see is one nobody removes, and the same report distinguishes "the migration has not landed"
 * from "the RPC is broken" in an incident. Same shape and same code allowlist as the web
 * surface's `refuseWithdrawnAccount` (apps/goodparts-web/src/lib/oauth.ts).
 */
export async function activeProcessingWithdrawals(expectedUid?: string | null): Promise<ProcessingWithdrawal[]> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('active_processing_withdrawals', { p_expected_uid: expectedUid ?? null }),
    expectedUid,
  );
  if (error) {
    if (!isMissingRpcError(error)) throw fromPostgrestError(error);
    Sentry.captureException(fromPostgrestError(error), {
      tags: { flow: 'activeProcessingWithdrawals', reason: 'missing_rpc' },
    });
    return activeWithdrawalsFromHistory(expectedUid);
  }
  if (!Array.isArray(data)) throw new Error('active_processing_withdrawals returned an unexpected response');
  return data.flatMap((row) => toActiveWithdrawal('active_processing_withdrawals', row));
}

export async function withdrawAccountProcessing(
  scope: WithdrawalScope,
  expectedUid?: string | null,
): Promise<string> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('withdraw_account_processing', { p_scope: scope }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string') throw new Error('withdraw_account_processing returned an unexpected response');
  return data;
}

export async function reinstateAccountProcessing(
  scope: WithdrawalScope,
  expectedUid?: string | null,
): Promise<void> {
  await requireSupabaseSession();
  const { error } = await withExpectedCaller(
    supabase.rpc('reinstate_account_processing', { p_scope: scope }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
}

/** Result of rename_part. `collision` = the new name maps to a DIFFERENT existing
 *  part; the client should offer to merge into `collisionPartId` instead of a
 *  failed rename. When false, the rename applied. */
export interface RenamePartResult {
  id: string;
  canonicalName: string;
  collision: boolean;
  collisionPartId: string | null;
}

/** One AI-suggested name for a part (GOO-315). */
export interface PartNameSuggestion {
  name: string;
  confidence?: number;
  reason?: string;
}

/** Response of the suggest-part-names edge function. `source: 'insufficient'`
 *  means the part has nothing to ground a name in yet (no quotes/description) —
 *  the UI shows a "journal more entries" state rather than empty suggestions. */
export interface PartNameSuggestions {
  suggestions: PartNameSuggestion[];
  source: 'ai' | 'insufficient';
}

/** Ask the backend for on-demand name ideas for a part (GOO-315). Unlike the other
 *  part mutations this calls a Supabase edge function (the LLM work runs there).
 *  The response is untrusted, so normalize every field defensively. */
export async function suggestPartNames(
  partId: string,
  limit?: number,
): Promise<PartNameSuggestions> {
  await requireSupabaseSession();
  const { data, error } = await supabase.functions.invoke('suggest-part-names', {
    body: { partId, ...(limit != null ? { limit } : {}) },
  });
  if (error) throw fromPostgrestError(error);
  // A malformed payload (not an object, or missing the suggestions array when the
  // source isn't the deliberate "insufficient" signal) is a real failure — throw so
  // the caller shows an error/retry, not a misleading empty state.
  if (typeof data !== 'object' || data === null) {
    throw new Error('suggest-part-names returned a malformed response');
  }
  const d = data as { suggestions?: unknown; source?: unknown };
  const source = d.source === 'insufficient' ? 'insufficient' : 'ai';
  if (source !== 'insufficient' && !Array.isArray(d.suggestions)) {
    throw new Error('suggest-part-names returned no suggestions array');
  }
  const suggestions = Array.isArray(d.suggestions)
    ? d.suggestions
        .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
        .map((s) => ({
          name: typeof s.name === 'string' ? s.name.trim() : '',
          // Reject NaN/Infinity (both typeof 'number') and clamp into [0, 1].
          confidence:
            typeof s.confidence === 'number' && Number.isFinite(s.confidence)
              ? Math.max(0, Math.min(1, s.confidence))
              : undefined,
          reason: typeof s.reason === 'string' ? s.reason : undefined,
        }))
        .filter((s) => s.name.length > 0)
    : [];
  return { suggestions, source };
}

/** Rename a part (server recomputes canonical_name). On a canonical collision the
 *  RPC does NOT mutate and returns collision info so the UI can offer a merge. */
export async function renamePart(partId: string, name: string): Promise<RenamePartResult> {
  await requireSupabaseSession();
  const { data, error } = await supabase.rpc('rename_part', { p_part_id: partId, p_name: name });
  if (error) throw fromPostgrestError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { id: string; canonical_name: string; collision: boolean; collision_part_id: string | null }
    | undefined;
  if (!row || typeof row.id !== 'string') {
    throw new Error('rename_part returned an unexpected response');
  }
  return {
    id: row.id,
    canonicalName: row.canonical_name,
    collision: row.collision,
    collisionPartId: row.collision_part_id,
  };
}

/** Delete a part. entry_parts history survives (FK SET NULL); relationships cascade. */
export async function deletePart(partId: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.rpc('delete_part', { p_part_id: partId });
  if (error) throw fromPostgrestError(error);
}

/** Fold `secondaryId` into `primaryId` (the survivor). Optional merged name/desc.
 *  Returns the surviving primary id. */
export async function mergeParts(
  primaryId: string,
  secondaryId: string,
  name?: string | null,
  description?: string | null,
  expectedUid?: string | null,
): Promise<string> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(supabase.rpc('merge_parts', {
    p_primary_part_id: primaryId,
    p_secondary_part_id: secondaryId,
    p_name: name ?? null,
    p_description: description ?? null,
  }), expectedUid);
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('merge_parts returned an unexpected response');
  }
  return data;
}

/** Result of rename_person. `collision` = the new name maps to a DIFFERENT existing
 *  mention; the client should offer to merge into `collisionPersonId` instead of a
 *  failed rename. When false, the rename applied. Mirrors RenamePartResult — the two
 *  RPCs share a shape deliberately, so the screens can share a flow. */
export interface RenamePersonResult {
  id: string;
  canonicalName: string;
  collision: boolean;
  collisionPersonId: string | null;
}

/** Rename a mention (server recomputes canonical_name). On a canonical collision the
 *  RPC does NOT mutate and returns collision info so the UI can offer a merge.
 *
 *  The rename also records the previous spelling in `name_aliases`, which is what makes
 *  it survive re-detection: a later entry still using the old name resolves back to this
 *  row instead of minting a duplicate (GOO-346). */
export async function renamePerson(personId: string, name: string): Promise<RenamePersonResult> {
  await requireSupabaseSession();
  const { data, error } = await supabase.rpc('rename_person', { p_person_id: personId, p_name: name });
  if (error) throw fromPostgrestError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { id: string; canonical_name: string; collision: boolean; collision_person_id: string | null }
    | undefined;
  if (!row || typeof row.id !== 'string') {
    throw new Error('rename_person returned an unexpected response');
  }
  return {
    id: row.id,
    canonicalName: row.canonical_name,
    collision: row.collision,
    collisionPersonId: row.collision_person_id ?? null,
  };
}

/** Fold `secondaryId` person into `primaryId` (the survivor keeps its name). Used to
 *  resolve a person disambiguation prompt (GOO-330). Returns the surviving id. */

/** GOO-457: set or clear a person's relationship. Setting hands the field to
 *  the user (detection can no longer overwrite it); clearing returns it to
 *  model control. No collision branch — relationship is not an identity key. */
export async function updatePersonRelationship(
  personId: string,
  relationship: string | null,
): Promise<{ id: string; relationship: string | null; setBy: string }> {
  await requireSupabaseSession();
  const { data, error } = await supabase.rpc('update_person_relationship', {
    p_person_id: personId,
    p_relationship: relationship,
  });
  if (error) throw fromPostgrestError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { id?: unknown; relationship?: unknown; relationship_set_by?: unknown }
    | undefined;
  if (!row || typeof row.id !== 'string') {
    throw new Error('update_person_relationship returned an unexpected response');
  }
  return {
    id: row.id,
    relationship: typeof row.relationship === 'string' ? row.relationship : null,
    setBy: typeof row.relationship_set_by === 'string' ? row.relationship_set_by : 'model',
  };
}
export async function mergePersons(primaryId: string, secondaryId: string, expectedUid?: string | null): Promise<string> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(supabase.rpc('merge_persons', {
    p_primary_person_id: primaryId,
    p_secondary_person_id: secondaryId,
  }), expectedUid);
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('merge_persons returned an unexpected response');
  }
  return data;
}

/** The most recent still-undoable merge whose survivor is `primaryId`, or null.
 *  Lets the UI offer an Undo affordance right after a merge (GOO-312). */
export interface UndoableMerge {
  mergeId: string;
  secondaryName: string;
}

export async function getUndoableMerge(primaryId: string): Promise<UndoableMerge | null> {
  await requireSupabaseSession();
  const { data, error } = await supabase.rpc('get_undoable_merge', { p_primary_part_id: primaryId });
  if (error) throw fromPostgrestError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { merge_id?: unknown; secondary_name?: unknown }
    | undefined;
  if (!row || typeof row.merge_id !== 'string') return null;
  return {
    mergeId: row.merge_id,
    secondaryName: typeof row.secondary_name === 'string' ? row.secondary_name : '',
  };
}

/** Reverse a merge (GOO-312): restores both parts to their pre-merge state.
 *  Returns the restored secondary part id. */
export async function undoMerge(mergeId: string): Promise<string> {
  await requireSupabaseSession();
  const { data, error } = await supabase.rpc('undo_merge', { p_merge_id: mergeId });
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('undo_merge returned an unexpected response');
  }
  return data;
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
  // Ensure a session (and respect the USE_SUPABASE flag-gate) before the
  // realtime channel subscribes, so RLS doesn't silently drop updates.
  await requireSupabaseSession();
  const channel = supabase
    .channel(`entry:${entryId}:${++channelSeq}`)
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

/** Current row for one entry — used to seed status before realtime delivers UPDATEs. */
export async function getEntryStatus(entryId: string): Promise<EntryRow | null> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('entries')
    .select('id,transcript,cleaned_transcript,status,analysis_error,title,mood_primary,themes,summary,created_at,updated_at')
    .eq('id', entryId)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return (data as EntryRow | null) ?? null;
}

/**
 * Mint a claim proving this session holds the CURRENT (anonymous) account.
 *
 * Must be called while still anonymous — `create_merge_claim` refuses any other
 * kind of session, because redeeming a claim deletes the account it names.
 */
export async function createMergeClaim(
  /** Bounds the request; the sign-in mints under the claim gate and must not hold it forever. */
  signal?: AbortSignal,
): Promise<{
  token: string;
  /**
   * The anonymous account this claim was minted from, from the same session read that authorised
   * the mint. The caller must not take it from a separate read: the session could move in between,
   * and the claim would then be settled against the wrong source (GOO-523).
   */
  sourceUid: string;
}> {
  const sourceUid = await requireSupabaseSession();
  // Checked after the session read, which the signal cannot interrupt: a caller that gave up while
  // it was pending must not have the mint sent afterwards (GOO-523).
  if (signal?.aborted) throw new Error('create_merge_claim abandoned before it was sent');
  const request = supabase.rpc('create_merge_claim');
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('create_merge_claim returned no token');
  }
  return { token: data, sourceUid };
}

/**
 * Redeem a claim: move the anonymous account's journal into the CURRENT one.
 *
 * Called after the session has switched, so `auth.uid()` is the destination. The
 * RPC is single-use and dies with the anonymous account it consumes.
 *
 * `signal` bounds the wait (GOO-523). It reaches only the request itself, not the session read
 * before it. What an aborted call fails with depends on the fetch underneath and on timing: under
 * Expo's fetch, an abort before the response headers arrive surfaces as a generic "fetch failed"
 * error, and one while the body is being read as an AbortError. So a caller must detect an abort
 * from its own `signal.aborted`, never from the error, and read it as "outcome unknown", never as
 * spent: the server may still have committed.
 */
export async function claimAnonymousData(
  token: string,
  /** The DESTINATION account the journal should move into; see submitEntry (GOO-557). */
  expectedUid?: string | null,
  signal?: AbortSignal,
): Promise<void> {
  await requireSupabaseSession();
  // Checked after the session read, which the signal cannot interrupt: a caller that gave up while
  // it was pending, and may have released the claim gate, must not have the redemption sent
  // afterwards (GOO-523).
  if (signal?.aborted) throw new Error('claim_anonymous_data abandoned before it was sent');
  const request = supabase.rpc('claim_anonymous_data', { p_token: token });
  const { error } = await withExpectedCaller(
    signal ? request.abortSignal(signal) : request,
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
}
