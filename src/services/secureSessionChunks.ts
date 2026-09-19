/**
 * Splitting a value small enough for the platform keychain to accept, and putting it
 * back together.
 *
 * The Supabase client persists a session as one `JSON.stringify(session)` string under
 * one key. Measured against a real session minted by this project's own GoTrue: **2112
 * bytes** — 928 of access-token JWT, 1062 of user object, the rest envelope. Expo's
 * SecureStore docs say "large payloads can be rejected by the underlying platform.
 * Historically, some iOS releases refused values above roughly 2048 bytes", and Expo
 * does not enforce a limit itself, so the failure would arrive as a native error at
 * write time.
 *
 * 2112 > 2048, and that figure is a LOWER bound on production:
 *   - it is an email user; production is anonymous, but the shape is comparable
 *   - the local `iss` claim is `http://127.0.0.1:54321/auth/v1`; production's project
 *     URL is longer, so the real JWT is bigger
 *   - the local refresh token was 12 bytes; production's are longer
 *
 * So a single-key write is not merely close to the limit, it is over it, and chunking
 * is required rather than defensive. Everything here is pure so the boundary arithmetic
 * is testable without a device — the I/O half lives in `src/supabase/secureStorage.ts`.
 */

/**
 * Bytes per chunk, comfortably under the ~2048 the platform has historically refused.
 *
 * Not 2048: that number is the point of FAILURE, and sizing to it leaves nothing for a
 * platform that counts the key, an encoding overhead, or a future tightening. 1600 puts
 * a measured 2112-byte session in two chunks with room to grow before it needs three,
 * and a chunk count changing is free — the count is stored, not inferred.
 */
export const MAX_CHUNK_BYTES = 1600;

/**
 * UTF-8 length without TextEncoder.
 *
 * Hand-rolled because this has to give the same answer under Jest's Node and under
 * Hermes, and `TextEncoder` availability in React Native depends on the runtime and
 * which polyfills happen to be imported. A sizing function that is absent at runtime
 * would throw inside the auth storage adapter, which is the worst place to discover it.
 *
 * Iterates code POINTS (`for…of`), not code units, so an emoji counts once at 4 bytes
 * rather than twice at 3.
 */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const character of value) {
    // Non-null asserted rather than defaulted: `for…of` over a string yields whole code
    // points and never an empty one, so `codePointAt(0)` cannot be undefined here. A
    // `?? 0` would read as defensive while being an unreachable branch — and an
    // unreachable branch in a 100%-covered module is a test that can never be written.
    const codePoint = character.codePointAt(0)!;
    if (codePoint < 0x80) bytes += 1;
    else if (codePoint < 0x800) bytes += 2;
    else if (codePoint < 0x10000) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

/**
 * Split `value` into pieces each at most `maxBytes` UTF-8 bytes.
 *
 * Splits on code-point boundaries. A naive `slice` by index can cut a surrogate pair in
 * half, and the two halves would each be a lone surrogate — re-joining them happens to
 * work, but each half written separately is no longer well-formed UTF-8 and the native
 * keychain layer is entitled to reject or mangle it. A session's user metadata can hold
 * any name the user typed, so this is not hypothetical.
 *
 * An empty string yields one empty chunk rather than none: zero chunks would be
 * indistinguishable from "nothing stored" on read, turning a legitimately empty value
 * into a sign-out.
 */
export function splitIntoChunks(value: string, maxBytes: number = MAX_CHUNK_BYTES): string[] {
  if (value === '') return [''];
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const character of value) {
    const characterBytes = utf8ByteLength(character);
    if (currentBytes + characterBytes > maxBytes && current !== '') {
      chunks.push(current);
      current = '';
      currentBytes = 0;
    }
    current += character;
    currentBytes += characterBytes;
  }
  chunks.push(current);
  return chunks;
}

/**
 * Reassemble, or null when any piece is missing.
 *
 * Null rather than a partial string, and this is the important one: a partially-written
 * or partially-wiped session that reassembles into truncated JSON would be handed to
 * `JSON.parse`, throw somewhere inside the Supabase client, and surface as an
 * unexplained auth failure. A missing piece means "there is no session here", which the
 * client already knows how to handle — it signs in again.
 */
export function joinChunks(chunks: readonly (string | null)[]): string | null {
  if (chunks.length === 0) return null;
  if (chunks.some((chunk) => chunk === null || chunk === undefined)) return null;
  return chunks.join('');
}

/**
 * SecureStore key for one piece.
 *
 * `.` is one of the four character classes SecureStore accepts (alphanumerics, `.`,
 * `-`, `_`), so this suffix cannot make a valid base key invalid.
 */
export function chunkKey(baseKey: string, index: number): string {
  return `${baseKey}.chunk.${index}`;
}

/** SecureStore key holding how many pieces the value was split into. */
export function chunkCountKey(baseKey: string): string {
  return `${baseKey}.chunks`;
}

/**
 * Chunk keys left over when a value is rewritten into FEWER pieces than before.
 *
 * Without this, shrinking from three chunks to two leaves chunk 2 on the keychain
 * forever. Harmless while the count says two — but it is a stale fragment of a previous
 * session sitting in secure storage, which is exactly what this feature exists to avoid
 * leaving lying around.
 */
export function staleChunkKeys(baseKey: string, previousCount: number, nextCount: number): string[] {
  const keys: string[] = [];
  for (let index = nextCount; index < previousCount; index += 1) {
    keys.push(chunkKey(baseKey, index));
  }
  return keys;
}

/**
 * How many chunk indices a removal sweeps when the count key itself cannot be read.
 *
 * 8 × MAX_CHUNK_BYTES is 12.8 KB, several times the measured session (2112 bytes, two chunks).
 */
export const UNREADABLE_BLOB_SWEEP_CHUNKS = 8;

/**
 * Chunk keys to delete when a value is removed but its count key cannot be decrypted (GOO-535).
 *
 * Without the count there is no telling how many pieces exist, and deleting only the count
 * leaves every chunk behind. The user chose to discard this blob, so sweeping a bounded range
 * of indices is the removal they asked for; deleting a key that was never written is a no-op.
 */
export function unreadableBlobChunkKeys(baseKey: string): string[] {
  return staleChunkKeys(baseKey, UNREADABLE_BLOB_SWEEP_CHUNKS, 0);
}

/**
 * Whether SecureStore will accept this key at all.
 *
 * "Keys may contain alphanumeric characters, `.`, `-`, and `_`." Every key this app
 * actually stores satisfies it — Supabase uses `sb-<project-ref>-auth-token` and the
 * merge claim list is `goodparts.pendingMergeClaims.v1`, written by claimSecureStore, not
 * this adapter — but the adapter must not assume that forever. An unsafe key is a reason
 * to fall back, never to throw: throwing inside the auth storage adapter breaks sign-in
 * for a naming problem.
 */
export function isSafeSecureStoreKey(key: string): boolean {
  return key.length > 0 && /^[A-Za-z0-9._-]+$/.test(key);
}

/** What the count key holds: how many pieces, and how long the whole value was. */
export interface ChunkMeta {
  count: number;
  length: number;
}

/**
 * Serialize the metadata written alongside the pieces.
 *
 * The length is carried so a read can tell a COMPLETE value from a torn one. Every
 * chunk key can be present and individually valid while the set is a mix of two writes
 * — the pieces do not know about each other. Handing that to the Supabase client means
 * truncated JSON throwing from somewhere inside it; comparing the length instead turns
 * it into a clean "no session", which is a state the client already handles.
 *
 * It does not RECOVER the session — nothing here can. It converts a confusing failure
 * into an ordinary one.
 */
export function encodeChunkMeta(meta: ChunkMeta): string {
  return JSON.stringify({ n: meta.count, len: meta.length });
}

/**
 * Parse the metadata, or null when it is absent or unusable.
 *
 * Null on anything unrecognised, including a bare integer written by an older build:
 * guessing at a format this did not write risks reading a stale layout as a valid one.
 */
export function decodeChunkMeta(raw: string | null): ChunkMeta | null {
  if (raw === null || raw === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { n, len } = parsed as { n?: unknown; len?: unknown };
    if (typeof n !== 'number' || typeof len !== 'number') return null;
    if (!Number.isInteger(n) || n < 0 || !Number.isInteger(len) || len < 0) return null;
    return { count: n, length: len };
  } catch {
    return null;
  }
}

/**
 * Whether the reassembled value is the one the metadata describes.
 *
 * Compared in UTF-16 code units (`String.length`), which is what the reader has in
 * hand — the writer records the same measure, so the two agree without either needing
 * to re-derive a byte count.
 */
export function isCompleteValue(value: string, meta: ChunkMeta): boolean {
  return value.length === meta.length;
}
