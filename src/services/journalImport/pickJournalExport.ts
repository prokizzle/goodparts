// The file picker for a journal export (GOO-784). `expo-document-picker` has shipped in the binary
// since build 99 (GOO-621) and nothing imported it until now; importing it from src/ does not move
// the Expo fingerprint.

import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

/** Far above any export worth reading: the import holds 50 entries and 200,000 characters. */
export const MAX_EXPORT_FILE_BYTES = 16 * 1024 * 1024;

export type PickedExport =
  | { readonly kind: 'picked'; readonly name: string; readonly mimeType: string | null; readonly content: Uint8Array }
  | { readonly kind: 'canceled' }
  | { readonly kind: 'too_big' }
  | { readonly kind: 'unreadable' };

/** Deletes the picker's cached copy: it holds the person's journal. Never throws. */
function discard(file: File): void {
  try {
    file.delete();
  } catch {
    // Best effort: the cache directory is the OS's to clear.
  }
}

/**
 * Reads the bytes, unless the file is too big, then always deletes the picker's cached copy: nothing
 * needs it once read or refused. The picker's reported size can be missing (some providers omit it),
 * so the cached copy's own size is checked too, before a single byte is read. A cached copy whose size
 * cannot be read (expo-file-system reports a failed stat as null) is refused as unreadable, unread:
 * the cap fails closed. Never rejects.
 */
async function readAndDiscard(uri: string, reportedSize: number): Promise<Uint8Array | 'too_big' | null> {
  const file = new File(uri);
  try {
    const actualSize = file.size;
    if (typeof actualSize !== 'number' || !Number.isFinite(actualSize)) return null;
    if (Math.max(reportedSize, actualSize) > MAX_EXPORT_FILE_BYTES) return 'too_big';
    return await file.bytes();
  } catch {
    return null;
  } finally {
    discard(file);
  }
}

export async function pickJournalExport(): Promise<PickedExport> {
  let result: DocumentPicker.DocumentPickerResult;
  try {
    // Any type: Markdown and CSV have no reliable picker filter on iOS, and the format is detected
    // from the name and content afterwards.
    result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  } catch {
    return { kind: 'unreadable' };
  }
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return { kind: 'canceled' };
  const content = await readAndDiscard(asset.uri, asset.size ?? 0);
  if (content === null) return { kind: 'unreadable' };
  if (content === 'too_big' || content.length > MAX_EXPORT_FILE_BYTES) return { kind: 'too_big' };
  return { kind: 'picked', name: asset.name, mimeType: asset.mimeType ?? null, content };
}
