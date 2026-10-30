/**
 * A FileHandle as expo-file-system 58 behaves (goodparts-7bq): `writeBytes` is async and rejects
 * with "file handle is closed" once `close()` has run; `writeBytesSync` writes at once. A caller
 * that fires `writeBytes` without awaiting it and then closes the handle in `finally` loses the
 * bytes, which is the GOODPARTS-ANDROID-14 crash. `write` sees only bytes that reached the file.
 */
export interface FileHandle58 {
  writeBytes(bytes: Uint8Array): Promise<void>;
  writeBytesSync(bytes: Uint8Array): void;
  close(): void;
}

export function fileHandle58(write: (bytes: Uint8Array) => unknown, close: () => unknown = () => {}): FileHandle58 {
  let closed = false;
  const assertOpen = () => {
    if (closed) throw new Error('file handle is closed');
  };
  return {
    async writeBytes(bytes) {
      await Promise.resolve();
      assertOpen();
      write(bytes);
    },
    writeBytesSync(bytes) {
      assertOpen();
      write(bytes);
    },
    close() {
      closed = true;
      close();
    },
  };
}
