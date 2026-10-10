/**
 * Single-entry deletes running on this phone, one per account and entry (GOO-1040).
 *
 * The screen's own guard ends when the screen does: leave an entry while its delete runs, open it
 * again, and the new screen would offer Delete a second time. begin_entry_delete keeps the first
 * stamp, so both flows would run, and either one's cancel could clear the stamp the other relies on
 * after its recording was already removed. A second request for an entry already being deleted
 * therefore joins the first and gets its result.
 *
 * The owed-cancel flush reads this too (entryDeleteOwedCancels), so it never cancels the stamp of a
 * delete that is running.
 */

let running: ReadonlyMap<string, Promise<unknown>> = new Map();

function keyFor(uid: string, entryId: string): string {
  return `${uid}\u0000${entryId}`;
}

function without(key: string): ReadonlyMap<string, Promise<unknown>> {
  const next = new Map(running);
  next.delete(key);
  return next;
}

export function isEntryDeleteInFlight(uid: string, entryId: string): boolean {
  return running.has(keyFor(uid, entryId));
}

/** Whether any delete of this account runs on this phone (the launch sweep waits for none). */
export function anyEntryDeleteInFlight(uid: string): boolean {
  const prefix = keyFor(uid, '');
  return [...running.keys()].some((key) => key.startsWith(prefix));
}

/**
 * Runs `start` unless a delete of this entry for this account is already running, in which case it
 * returns that delete's promise. The entry counts as running until the promise settles.
 */
export function joinEntryDelete<T>(uid: string, entryId: string, start: () => Promise<T>): Promise<T> {
  const key = keyFor(uid, entryId);
  const existing = running.get(key);
  if (existing) return existing as Promise<T>;
  // No newer attempt for this key can exist until this one is removed, so removal is unconditional.
  const attempt = start().finally(() => {
    running = without(key);
  });
  running = new Map([...running, [key, attempt]]);
  return attempt;
}
