import {
  chunkCountKey,
  chunkKey,
  decodeChunkMeta,
  encodeChunkMeta,
  isCompleteValue,
  isSafeSecureStoreKey,
  joinChunks,
  MAX_CHUNK_BYTES,
  splitIntoChunks,
  staleChunkKeys,
  UNREADABLE_BLOB_SWEEP_CHUNKS,
  unreadableBlobChunkKeys,
  utf8ByteLength,
} from '../secureSessionChunks';

/** The measured size of a real session from this project's GoTrue: 2112 bytes. */
const MEASURED_SESSION_BYTES = 2112;
const realisticSession = 'a'.repeat(MEASURED_SESSION_BYTES);

describe('utf8ByteLength', () => {
  it('counts ASCII as one byte', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('')).toBe(0);
  });

  it('counts multi-byte characters at their real width', () => {
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('☕')).toBe(3);
  });

  it('counts an astral character once, not twice', () => {
    // '😀' is two UTF-16 code units and four UTF-8 bytes. Counting code units would
    // say six, which would size chunks against a length the platform never sees.
    expect('😀'.length).toBe(2);
    expect(utf8ByteLength('😀')).toBe(4);
  });
});

describe('splitIntoChunks', () => {
  it('splits a real-sized session into more than one chunk', () => {
    // The whole reason this module exists: 2112 bytes is over the ~2048 the platform
    // has historically refused, so a single-key write is not an option.
    expect(MEASURED_SESSION_BYTES).toBeGreaterThan(2048);
    expect(splitIntoChunks(realisticSession).length).toBeGreaterThan(1);
  });

  it('keeps every chunk within the limit', () => {
    for (const chunk of splitIntoChunks(realisticSession)) {
      expect(utf8ByteLength(chunk)).toBeLessThanOrEqual(MAX_CHUNK_BYTES);
    }
  });

  it('round-trips exactly', () => {
    expect(joinChunks(splitIntoChunks(realisticSession))).toBe(realisticSession);
  });

  it('does not split a value that already fits', () => {
    expect(splitIntoChunks('short')).toEqual(['short']);
  });

  it('yields one empty chunk for an empty value, not zero', () => {
    // Zero chunks would read back as "nothing stored", turning a legitimately empty
    // value into a sign-out.
    expect(splitIntoChunks('')).toEqual(['']);
    expect(joinChunks(splitIntoChunks(''))).toBe('');
  });

  it('never cuts a surrogate pair in half', () => {
    // A user's display name rides along inside the session's user metadata, so an emoji
    // in it is ordinary. Two lone surrogates written to separate keys are not
    // well-formed UTF-8, and the native layer may reject or mangle them.
    const emoji = '😀'.repeat(1000);
    const chunks = splitIntoChunks(emoji, 10);
    for (const chunk of chunks) {
      expect(chunk).toBe(chunk.normalize());
      // A lone surrogate survives neither of these intact.
      expect([...chunk].every((c) => c.codePointAt(0)! < 0xd800 || c.codePointAt(0)! > 0xdfff)).toBe(true);
    }
    expect(joinChunks(chunks)).toBe(emoji);
  });

  it('handles a character wider than the whole budget rather than looping', () => {
    // maxBytes below one character's width must still make progress. The chunk
    // overflows by design — refusing would mean the value could never be stored.
    const chunks = splitIntoChunks('😀😀', 2);
    expect(chunks).toEqual(['😀', '😀']);
    expect(joinChunks(chunks)).toBe('😀😀');
  });

  it('round-trips mixed-width content at an awkward boundary', () => {
    const mixed = `${'a'.repeat(7)}é☕😀${'b'.repeat(7)}`;
    expect(joinChunks(splitIntoChunks(mixed, 8))).toBe(mixed);
  });
});

describe('joinChunks', () => {
  it('returns null when any piece is missing', () => {
    // Partial JSON handed to the Supabase client throws somewhere inside it and
    // surfaces as an unexplained auth failure. Null is a state it already handles.
    expect(joinChunks(['{"access', null])).toBeNull();
    expect(joinChunks([null])).toBeNull();
  });

  it('returns null for no pieces at all', () => {
    expect(joinChunks([])).toBeNull();
  });

  it('joins in the order given', () => {
    expect(joinChunks(['a', 'b', 'c'])).toBe('abc');
  });
});

describe('key naming', () => {
  it('produces keys SecureStore will accept', () => {
    const base = 'sb-leedktubqleobkmejral-auth-token';
    expect(isSafeSecureStoreKey(chunkKey(base, 0))).toBe(true);
    expect(isSafeSecureStoreKey(chunkCountKey(base))).toBe(true);
  });

  it('accepts the four keys this app actually stores', () => {
    expect(isSafeSecureStoreKey('sb-leedktubqleobkmejral-auth-token')).toBe(true);
    expect(isSafeSecureStoreKey('goodparts.pendingMergeClaim')).toBe(true);
    expect(isSafeSecureStoreKey('goodparts.pendingMergeClaimDestination')).toBe(true);
    expect(isSafeSecureStoreKey('goodparts.pendingMergeClaimSource')).toBe(true);
  });

  it('rejects keys with characters SecureStore does not allow', () => {
    // Docs: "Keys may contain alphanumeric characters, `.`, `-`, and `_`."
    expect(isSafeSecureStoreKey('has space')).toBe(false);
    expect(isSafeSecureStoreKey('has/slash')).toBe(false);
    expect(isSafeSecureStoreKey('has:colon')).toBe(false);
    expect(isSafeSecureStoreKey('')).toBe(false);
  });

  it('numbers chunks distinctly', () => {
    expect(chunkKey('k', 0)).not.toBe(chunkKey('k', 1));
    expect(chunkKey('k', 0)).not.toBe(chunkCountKey('k'));
  });
});

describe('staleChunkKeys', () => {
  it('names the chunks left behind when a value shrinks', () => {
    expect(staleChunkKeys('k', 3, 2)).toEqual([chunkKey('k', 2)]);
    expect(staleChunkKeys('k', 5, 2)).toEqual([chunkKey('k', 2), chunkKey('k', 3), chunkKey('k', 4)]);
  });

  it('names nothing when a value grows or stays the same', () => {
    expect(staleChunkKeys('k', 2, 3)).toEqual([]);
    expect(staleChunkKeys('k', 2, 2)).toEqual([]);
  });

  it('names every chunk when a value is removed entirely', () => {
    expect(staleChunkKeys('k', 2, 0)).toEqual([chunkKey('k', 0), chunkKey('k', 1)]);
  });
});

describe('unreadableBlobChunkKeys', () => {
  it('names every chunk index a session could plausibly use, from 0', () => {
    const keys = unreadableBlobChunkKeys('k');
    expect(keys).toHaveLength(UNREADABLE_BLOB_SWEEP_CHUNKS);
    expect(keys[0]).toBe(chunkKey('k', 0));
    expect(keys[keys.length - 1]).toBe(chunkKey('k', UNREADABLE_BLOB_SWEEP_CHUNKS - 1));
  });

  it('covers a session several times the measured size', () => {
    expect(UNREADABLE_BLOB_SWEEP_CHUNKS * MAX_CHUNK_BYTES).toBeGreaterThanOrEqual(4 * MEASURED_SESSION_BYTES);
  });
});

describe('chunk metadata', () => {
  it('round-trips', () => {
    const meta = { count: 2, length: 2112 };
    expect(decodeChunkMeta(encodeChunkMeta(meta))).toEqual(meta);
  });

  it('reads a torn value as incomplete rather than handing back truncated JSON', () => {
    // Every chunk key can be present and individually valid while the SET is a mix of
    // two writes — the pieces do not know about each other.
    const meta = { count: 2, length: 2112 };
    expect(isCompleteValue('a'.repeat(2112), meta)).toBe(true);
    expect(isCompleteValue('a'.repeat(1600), meta)).toBe(false);
  });

  it('returns null for anything it did not write', () => {
    expect(decodeChunkMeta(null)).toBeNull();
    expect(decodeChunkMeta('')).toBeNull();
    expect(decodeChunkMeta('2')).toBeNull(); // a bare count from an older layout
    expect(decodeChunkMeta('not json')).toBeNull();
    expect(decodeChunkMeta('{"n":2}')).toBeNull();
    expect(decodeChunkMeta('{"n":"2","len":10}')).toBeNull();
    expect(decodeChunkMeta('[]')).toBeNull();
    expect(decodeChunkMeta('null')).toBeNull();
  });

  it('rejects nonsensical numbers', () => {
    expect(decodeChunkMeta('{"n":-1,"len":10}')).toBeNull();
    expect(decodeChunkMeta('{"n":1.5,"len":10}')).toBeNull();
    expect(decodeChunkMeta('{"n":1,"len":-3}')).toBeNull();
  });

  it('describes an empty value as one chunk of zero length', () => {
    const chunks = splitIntoChunks('');
    const meta = { count: chunks.length, length: 0 };
    expect(decodeChunkMeta(encodeChunkMeta(meta))).toEqual({ count: 1, length: 0 });
    expect(isCompleteValue('', meta)).toBe(true);
  });
});
