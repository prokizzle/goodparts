/**
 * Whether this run has found the database without the single-entry delete RPCs (GOO-1040).
 *
 * There is no probe RPC: the first attempt finds out, before any side effect (begin_entry_delete
 * answers PGRST202 / 42883, or 42501 while it has no client grant), and the action is hidden from then on. Process memory only, on
 * purpose: migrations apply on merge, so a relaunch after the backend ships offers it again.
 */
let unavailable = false;

export function isEntryDeleteUnavailable(): boolean {
  return unavailable;
}

export function markEntryDeleteUnavailable(): void {
  unavailable = true;
}
