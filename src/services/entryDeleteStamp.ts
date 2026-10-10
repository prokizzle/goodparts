/**
 * The stamp token of one delete attempt (GOO-1050). begin_entry_delete records it as the owner of
 * the entry's stamp, and cancel_entry_delete and delete_entry then act only while it still is, so
 * a phone's cleanup never clears a stamp another phone's later begin took over.
 *
 * Made here, before begin is sent, so a begin whose answer is lost can still be cancelled under it.
 * The server reads it as a uuid. Hermes may or may not expose Web Crypto, and the app ships no
 * crypto module (adding one would move the Expo fingerprint), so it falls back to Math.random, as
 * sentryUser does: the token only has to differ between one account's own attempts at one entry.
 */

type RandomSource = {
  randomUUID?: () => string;
  getRandomValues?: <T extends Uint8Array>(bytes: T) => T;
};

const UUID_BYTES = 16;

function randomBytes(source: RandomSource | undefined, random: () => number): Uint8Array {
  const bytes = new Uint8Array(UUID_BYTES);
  if (typeof source?.getRandomValues === 'function') return source.getRandomValues(bytes);
  return bytes.map(() => Math.floor(random() * 256));
}

export function newEntryDeleteStamp(
  source: RandomSource | undefined = (globalThis as { crypto?: RandomSource }).crypto,
  random: () => number = Math.random,
): string {
  if (typeof source?.randomUUID === 'function') return source.randomUUID().toLowerCase();
  const bytes = randomBytes(source, random);
  // RFC 9562 version 4 and variant bits.
  const marked = bytes.map((b, i) => (i === 6 ? (b & 0x0f) | 0x40 : i === 8 ? (b & 0x3f) | 0x80 : b));
  const hex = Array.from(marked, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
