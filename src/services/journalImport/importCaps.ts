// The `import_entries` limits, mirrored so the review step never lets a person confirm an import
// the server would refuse (decision 017: "the review step mirrors every cap, the 4,000,000-byte
// JSON cap included"). Source of truth: backend/supabase/migrations/20260929000001.

export interface ImportCaps {
  /** Entries per import (`import_too_many_entries`). */
  readonly maxEntries: number;
  /** Words per entry, as runs of non-space (`import_entry_too_short`). */
  readonly minWords: number;
  /** Characters per entry after trimming (`import_entry_too_long`). */
  readonly maxEntryChars: number;
  /** Characters across the import (`import_too_large`). */
  readonly maxImportChars: number;
  /** `octet_length(p_entries::text)`, checked before anything else (`import_payload_too_large`). */
  readonly maxPayloadBytes: number;
}

export const IMPORT_CAPS: ImportCaps = {
  maxEntries: 50,
  minWords: 5,
  maxEntryChars: 20_000,
  maxImportChars: 200_000,
  maxPayloadBytes: 4_000_000,
};

/** One entry as `import_entries` reads it: `{text, occurred_at}`, no other key. */
export interface ImportEntryPayload {
  readonly text: string;
  readonly occurred_at: string | null;
}

/** Postgres `char_length` counts code points; a JS string's length counts UTF-16 units. */
export function codePointLength(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

export function wordCount(text: string): number {
  return text.match(/\S+/g)?.length ?? 0;
}

export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const point = char.codePointAt(0) as number;
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return bytes;
}

// Each entry renders two keys (two colons, one comma inside the object).
const JSONB_SPACES_PER_ENTRY = 3;

/**
 * The payload's size as the server measures it. jsonb's text form puts a space after every
 * structural `:` and `,`, so it is slightly larger than `JSON.stringify`: one comma between each
 * pair of entries, and three separators inside each.
 */
export function renderedPayloadBytes(payload: readonly ImportEntryPayload[]): number {
  const separators = payload.length * JSONB_SPACES_PER_ENTRY + Math.max(payload.length - 1, 0);
  return utf8ByteLength(JSON.stringify(payload)) + separators;
}
