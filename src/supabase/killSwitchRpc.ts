/**
 * The pure half of the kill switches read (GOO-1019): the keys, the result shape and the response
 * parser for `current_kill_switches(p_app)` (backend migration 20261010003000). No client, no I/O:
 * killSwitches.ts makes the call, and services/killSwitches.ts imports only this file, so the
 * gates never load supabase-js.
 */

/** This build's app, as the server's `kill_switches.app` names it. */
export const KILL_SWITCH_APP = 'goodparts';

// GOO-1034: vault_reads and vault_writes move the journal's reads and writes onto the vault. A server
// without their rows, or an older one, answers without them, and the app reads that as off
// (services/killSwitches.ts), the opposite of the three feature switches. GOO-1020:
// collection_grant_gate reads the same way: on, the server refuses journal text from an account
// whose collection grant it has not recorded, so the app waits for the acknowledgement first.
export const KILL_SWITCH_KEYS = [
  'paywall',
  'recording',
  'cloud_voice',
  'vault_reads',
  'vault_writes',
  'collection_grant_gate',
] as const;

export type KillSwitchKey = (typeof KILL_SWITCH_KEYS)[number];

/** What the server said for each key it returned. A key it left out is absent. */
export type KillSwitchRows = Readonly<Partial<Record<KillSwitchKey, boolean>>>;

export type KillSwitchRead =
  | { kind: 'read'; rows: KillSwitchRows }
  | { kind: 'unavailable' }
  | { kind: 'failed' };

export function isKillSwitchKey(value: unknown): value is KillSwitchKey {
  return typeof value === 'string' && (KILL_SWITCH_KEYS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The RPC's rows, or null when the response is not the RPC's. A key this build does not know is
 * skipped rather than refused, so the server can add a switch before the app knows it.
 */
export function parseKillSwitchRows(data: unknown): KillSwitchRows | null {
  if (!Array.isArray(data)) return null;
  const entries: [KillSwitchKey, boolean][] = [];
  for (const row of data) {
    if (!isRecord(row) || typeof row.key !== 'string' || typeof row.enabled !== 'boolean') return null;
    if (isKillSwitchKey(row.key)) entries.push([row.key, row.enabled]);
  }
  return Object.fromEntries(entries) as KillSwitchRows;
}
