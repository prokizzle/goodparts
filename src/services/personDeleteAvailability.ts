/**
 * Whether this run has found the database without `delete_person` (GOO-1041).
 *
 * The app can ship before the migration applies. The first call finds out (PGRST202 / 42883, before
 * any side effect), and the person delete is hidden from then on, with no error shown. Process
 * memory only, as entryDeleteAvailability.ts: migrations apply on merge, so a relaunch offers it
 * again.
 */
let unavailable = false;

export function isPersonDeleteUnavailable(): boolean {
  return unavailable;
}

export function markPersonDeleteUnavailable(): void {
  unavailable = true;
}

/** Thrown by deletePerson when the database has no delete_person; nothing was changed. */
export class PersonDeleteUnavailableError extends Error {
  constructor() {
    super('delete_person is not deployed');
    this.name = 'PersonDeleteUnavailableError';
  }
}
