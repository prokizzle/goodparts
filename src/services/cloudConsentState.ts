import type {
  CloudConsentGrant,
  ConsentChannel,
  TakeConsentOwner,
  TranscriptionPreference,
} from './transcriptionPreferenceState';

/**
 * How many accounts' grants are kept, newest first. A device sees an account per anonymous stint,
 * so this bounds a runaway record rather than a working set. An evicted account is asked again.
 */
export const MAX_CLOUD_CONSENTS = 16;

function isUid(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * At most {@link MAX_CLOUD_CONSENTS}, newest first, but a grant the ledger has not acknowledged
 * outlasts any it has: the server already holds the evidence of a recorded one, and the device is
 * the only holder of an unrecorded one until it is sent (GOO-893).
 */
function newestConsents(
  consents: Readonly<Record<string, CloudConsentGrant>>,
): Readonly<Record<string, CloudConsentGrant>> {
  const entries = Object.entries(consents);
  if (entries.length <= MAX_CLOUD_CONSENTS) return consents;
  const rank = (grant: CloudConsentGrant) => (grant.recorded ? 1 : 0);
  return Object.fromEntries(
    entries.sort(([, a], [, b]) => rank(a) - rank(b) || b.at - a.at).slice(0, MAX_CLOUD_CONSENTS),
  );
}

function withConsent(
  pref: TranscriptionPreference,
  uid: string,
  grant: CloudConsentGrant,
): TranscriptionPreference {
  return { ...pref, cloudConsents: newestConsents({ ...pref.cloudConsents, [uid]: grant }) };
}

function ownGrant(pref: TranscriptionPreference, uid: string | null | undefined): CloudConsentGrant | null {
  if (!isUid(uid) || !Object.prototype.hasOwnProperty.call(pref.cloudConsents, uid)) return null;
  return pref.cloudConsents[uid];
}

/**
 * `uid`'s consent to the current disclosure, stamped `at`. With no session (`uid` null or empty) the
 * grant is held unbound, for the first account signed in to claim.
 */
export function grantConsentForDisclosure(
  pref: TranscriptionPreference,
  uid: string | null,
  at: number,
  version: string,
  channel?: ConsentChannel,
): TranscriptionPreference {
  const grant: CloudConsentGrant = { at, version, ...(channel ? { channel } : {}) };
  if (!isUid(uid)) return { ...pref, unboundCloudConsent: grant };
  return withConsent(pref, uid, grant);
}

/**
 * The unbound grant given to `uid` and cleared, keeping `uid`'s own grant when it has one. Returns
 * `pref` itself when there is no unbound grant or no account to give it to.
 */
export function bindUnboundConsent(pref: TranscriptionPreference, uid: string): TranscriptionPreference {
  const unbound = pref.unboundCloudConsent;
  if (!unbound || !isUid(uid)) return pref;
  const cleared = { ...pref, unboundCloudConsent: null };
  return ownGrant(pref, uid) ? cleared : withConsent(cleared, uid, unbound);
}

/** `uid`'s own current grant, acknowledged or not, or null. */
export function cloudConsentFor(pref: TranscriptionPreference, uid: string | null | undefined): CloudConsentGrant | null {
  return ownGrant(pref, uid);
}

/** `uid`'s grant when the server ledger has not acknowledged it yet: the outbox (GOO-893). */
export function unrecordedGrantFor(
  pref: TranscriptionPreference,
  uid: string | null | undefined,
): CloudConsentGrant | null {
  const grant = ownGrant(pref, uid);
  return grant && !grant.recorded ? grant : null;
}

/**
 * `uid`'s grant stamped `at`, marked acknowledged by the ledger. `pref` itself when the grant has
 * since been replaced or removed, so an answer about an older grant never marks a newer one.
 */
export function markGrantRecorded(pref: TranscriptionPreference, uid: string, at: number): TranscriptionPreference {
  const grant = ownGrant(pref, uid);
  if (!grant || grant.at !== at || grant.recorded) return pref;
  return { ...pref, cloudConsents: { ...pref.cloudConsents, [uid]: { ...grant, recorded: true } } };
}

/**
 * `uid`'s grant removed: the server revoked it or a withdrawal is in force (GOO-893). With `at`,
 * only the grant stamped `at`, so a fresh grant given meanwhile is kept. `pref` itself when there
 * is nothing to remove. The next cloud take asks again.
 */
export function dropGrant(pref: TranscriptionPreference, uid: string, at?: number): TranscriptionPreference {
  const grant = ownGrant(pref, uid);
  if (!grant || (at !== undefined && grant.at !== at)) return pref;
  const { [uid]: _dropped, ...rest } = pref.cloudConsents;
  return { ...pref, cloudConsents: rest };
}

/**
 * `uid`'s grant restored from the ledger's live row for the CURRENT disclosure, stamped with the
 * server's grant time and already acknowledged (GOO-893). Only the caller decides that the row is
 * current; this never widens the exact-version rule.
 */
export function restoreGrantForDisclosure(
  pref: TranscriptionPreference,
  uid: string,
  at: number,
  version: string,
): TranscriptionPreference {
  const existing = ownGrant(pref, uid);
  if (existing && existing.at === at && existing.recorded) return pref;
  const channel = existing?.channel;
  return withConsent(pref, uid, {
    at,
    version,
    ...(channel ? { channel } : {}),
    recorded: true,
  });
}

/**
 * Whether a queued take may go to the cloud: its owner consented to the current disclosure, or,
 * for a take a proven merge re-owned (GOO-526), the anonymous account that recorded it did. The
 * second covers only that take: the destination's own takes still need the destination's grant.
 */
export function takeHasCloudConsent(pref: TranscriptionPreference, take: TakeConsentOwner): boolean {
  return ownGrant(pref, take.uid) !== null || ownGrant(pref, take.mergedFrom) !== null;
}
