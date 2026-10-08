/** The cloud disclosure a grant was given against; bump it when `CLOUD_DISCLOSURE_TEXT` changes. */
export const CLOUD_CONSENT_VERSION = '2026-10-08';

export type TranscriptionChoice = 'cloud' | 'onDevice';

/**
 * Where a grant was given, as the server consent ledger records it (GOO-893). A grant written by a
 * bundle before the ledger has none and is sent as `device_backfill`.
 */
export type ConsentChannel = 'app_onboarding' | 'app_settings' | 'app_record_prompt' | 'app_queued_prompt';

const CHANNELS: readonly ConsentChannel[] = ['app_onboarding', 'app_settings', 'app_record_prompt', 'app_queued_prompt'];

/**
 * One account's consent to cloud transcription: when, and against which disclosure.
 *
 * `recorded` is true once the server ledger acknowledged the grant (GOO-893). Absent means not yet:
 * the stored grant IS the outbox, so a grant written offline, by an older bundle, or before a
 * rollback and roll-forward is simply sent again under the same key, which is idempotent. An older
 * bundle reads only `at` and `version` and drops the rest when it rewrites, which leaves the grant
 * looking unrecorded, the safe direction.
 */
export interface CloudConsentGrant {
  readonly at: number;
  readonly version: string;
  readonly channel?: ConsentChannel;
  readonly recorded?: true;
}

/**
 * The transcription preference, one record per device.
 *
 * The engine `choice` is device-wide. Consent is not (GOO-654): a grant belongs to the account that
 * gave it, so a second account on the same device sees the disclosure and consents itself, and a
 * queued take goes to the cloud only on its own owner's grant. Only grants for the CURRENT
 * disclosure are ever held; an older one reads as no grant.
 */
export interface TranscriptionPreference {
  choice: TranscriptionChoice | null;
  /** Current-disclosure grants, by account uid. */
  cloudConsents: Readonly<Record<string, CloudConsentGrant>>;
  /**
   * A current grant no account holds yet: the one device-wide grant of the build before per-account
   * consent, or one given while no session existed. The first account signed in claims it
   * ({@link bindUnboundConsent}); until then it covers nobody.
   */
  unboundCloudConsent: CloudConsentGrant | null;
}

export const DEFAULT_TRANSCRIPTION_PREFERENCE: TranscriptionPreference = {
  choice: null,
  cloudConsents: {},
  unboundCloudConsent: null,
};

/**
 * How many accounts' grants are kept, newest first. A device sees an account per anonymous stint,
 * so this bounds a runaway record rather than a working set. An evicted account is asked again.
 */
export const MAX_CLOUD_CONSENTS = 16;

const CHOICES: readonly TranscriptionChoice[] = ['cloud', 'onDevice'];

function isChoice(v: unknown): v is TranscriptionChoice {
  return typeof v === 'string' && (CHOICES as readonly string[]).includes(v);
}

function isUid(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** A grant for the current disclosure with a usable timestamp, or null. */
function currentGrant(at: unknown, version: unknown): CloudConsentGrant | null {
  if (version !== CLOUD_CONSENT_VERSION) return null;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null;
  return { at, version };
}

function isChannel(v: unknown): v is ConsentChannel {
  return typeof v === 'string' && (CHANNELS as readonly string[]).includes(v);
}

/** Read a current grant from one stored object, rejecting malformed or stale records. */
function currentGrantFromRecord(raw: unknown): CloudConsentGrant | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { at, version, channel, recorded } = raw as {
    at?: unknown;
    version?: unknown;
    channel?: unknown;
    recorded?: unknown;
  };
  const grant = currentGrant(at, version);
  if (!grant) return null;
  return {
    ...grant,
    ...(isChannel(channel) ? { channel } : {}),
    ...(recorded === true ? { recorded: true as const } : {}),
  };
}

function parseConsents(raw: unknown): Record<string, CloudConsentGrant> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>).flatMap(([uid, value]) => {
    const grant = isUid(uid) ? currentGrantFromRecord(value) : null;
    return grant ? [[uid, grant] as const] : [];
  });
  return Object.fromEntries(entries);
}

/**
 * Tolerant of empty storage, corrupt JSON, and partial/legacy objects.
 *
 * The unbound grant is read from its own `unboundCloudConsent` key first (what this build
 * writes; see {@link serializeTranscriptionPreference}). Falling back to the top-level
 * `cloudConsentGrantedAt` + `cloudConsentVersion` pair is READ-ONLY compatibility for storage
 * this build never wrote itself: either a genuinely older install's device-wide grant (the build
 * before per-account consent), or storage an even older OTA bundle wrote after a rollback past
 * this one. This build never writes that pair — writing it back would recreate the rollback hole
 * this exists to close (GOO-654 follow-up).
 */
export function parseTranscriptionPreference(raw: unknown): TranscriptionPreference {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  const obj = raw as Record<string, unknown>;
  return {
    choice: isChoice(obj.choice) ? obj.choice : null,
    cloudConsents: parseConsents(obj.cloudConsents),
    unboundCloudConsent:
      currentGrantFromRecord(obj.unboundCloudConsent) ?? currentGrant(obj.cloudConsentGrantedAt, obj.cloudConsentVersion),
  };
}

/**
 * The stored form. An unbound grant is written under its OWN `unboundCloudConsent` key, never as
 * the legacy top-level `cloudConsentGrantedAt` stamp the build before per-account consent reads.
 *
 * That build treats `cloudConsentGrantedAt` as one device-wide grant covering whoever is signed
 * in — it has no notion of per-account consent at all. Writing an unbound grant back under that
 * key would mean an OTA rollback to that build treats it as consent for WHATEVER account is live
 * then, not necessarily the account (if any) that will eventually claim it here. A build that
 * onboards before any session exists can produce exactly that state, so this is reachable, not
 * theoretical. Omitting the key means a rollback finds no device-wide grant and re-prompts —
 * every account, the safe direction, never a silent cross-account grant.
 */
export function serializeTranscriptionPreference(pref: TranscriptionPreference): string {
  const unbound = pref.unboundCloudConsent;
  return JSON.stringify({
    choice: pref.choice,
    cloudConsents: pref.cloudConsents,
    ...(unbound
      ? { unboundCloudConsent: { at: unbound.at, version: unbound.version, channel: unbound.channel } }
      : {}),
  });
}

export function setChoice(
  pref: TranscriptionPreference,
  choice: TranscriptionChoice,
): TranscriptionPreference {
  return { ...pref, choice };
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

/**
 * `uid`'s consent to the current disclosure, stamped `at`. With no session (`uid` null or empty) the
 * grant is held unbound, for the first account signed in to claim.
 */
export function grantConsent(
  pref: TranscriptionPreference,
  uid: string | null,
  at: number,
  channel?: ConsentChannel,
): TranscriptionPreference {
  const grant: CloudConsentGrant = { at, version: CLOUD_CONSENT_VERSION, ...(channel ? { channel } : {}) };
  if (!isUid(uid)) return { ...pref, unboundCloudConsent: grant };
  return withConsent(pref, uid, grant);
}

function ownGrant(pref: TranscriptionPreference, uid: string | null | undefined): CloudConsentGrant | null {
  if (!isUid(uid) || !Object.prototype.hasOwnProperty.call(pref.cloudConsents, uid)) return null;
  return pref.cloudConsents[uid];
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
export function restoreGrant(pref: TranscriptionPreference, uid: string, at: number): TranscriptionPreference {
  const existing = ownGrant(pref, uid);
  if (existing && existing.at === at && existing.recorded) return pref;
  const channel = existing?.channel;
  return withConsent(pref, uid, {
    at,
    version: CLOUD_CONSENT_VERSION,
    ...(channel ? { channel } : {}),
    recorded: true,
  });
}

/** When `uid` consented to the current disclosure, or null: the record-time prompt's input. */
export function cloudConsentGrantedAtFor(
  pref: TranscriptionPreference,
  uid: string | null,
): number | null {
  return ownGrant(pref, uid)?.at ?? null;
}

/** The owner a queued take carries, and the anonymous account a proven merge moved it from. */
export interface TakeConsentOwner {
  readonly uid?: string | null;
  readonly mergedFrom?: string;
}

/**
 * Whether a queued take may go to the cloud: its owner consented to the current disclosure, or,
 * for a take a proven merge re-owned (GOO-526), the anonymous account that recorded it did. The
 * second covers only that take: the destination's own takes still need the destination's grant.
 */
export function takeHasCloudConsent(pref: TranscriptionPreference, take: TakeConsentOwner): boolean {
  return ownGrant(pref, take.uid) !== null || ownGrant(pref, take.mergedFrom) !== null;
}

export type EffectiveEngine = 'whisperOnDevice' | 'cloudAssemblyAI';

/** Cloud only when the dual-flag gate is on AND the user hasn't explicitly chosen
 *  on-device. Flags off ⇒ always whisper (production default until compliance).
 *
 *  `onDeviceSelectable` (v1, GOO-574) makes a stored on-device choice inert without erasing
 *  it: while it is false the app never routes a take to whisper on the strength of a choice,
 *  and flipping it back restores whatever the user had picked. Defaults to true so the only
 *  caller that opts into the v1 behaviour is the registry — every other caller keeps the
 *  historical meaning, where an explicit choice always won.
 *
 *  It deliberately does NOT override the flag gate above: with cloud off there is no other
 *  engine to route to, so whisper remains the answer regardless. */
export function resolveEffectiveEngine(input: {
  choice: TranscriptionChoice | null;
  cloudEnabled: boolean;
  onDeviceSelectable?: boolean;
}): EffectiveEngine {
  if (!input.cloudEnabled) return 'whisperOnDevice';
  if (input.choice === 'onDevice' && input.onDeviceSelectable !== false) return 'whisperOnDevice';
  return 'cloudAssemblyAI';
}

/** Just-in-time consent: prompt only before a first cloud upload with no prior consent. */
export function shouldPromptCloudConsent(input: {
  engine: EffectiveEngine;
  consentGrantedAt: number | null;
}): boolean {
  return input.engine === 'cloudAssemblyAI' && input.consentGrantedAt === null;
}
