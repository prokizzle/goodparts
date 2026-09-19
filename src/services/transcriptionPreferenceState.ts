/** The cloud disclosure a grant was given against; bump it when `CLOUD_DISCLOSURE` changes. */
export const CLOUD_CONSENT_VERSION = '2026-09-19';

export type TranscriptionChoice = 'cloud' | 'onDevice';

/** One account's consent to cloud transcription: when, and against which disclosure. */
export interface CloudConsentGrant {
  readonly at: number;
  readonly version: string;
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

function parseConsents(raw: unknown): Record<string, CloudConsentGrant> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>).flatMap(([uid, value]) => {
    if (!isUid(uid) || typeof value !== 'object' || value === null) return [];
    const { at, version } = value as { at?: unknown; version?: unknown };
    const grant = currentGrant(at, version);
    return grant ? [[uid, grant] as const] : [];
  });
  return Object.fromEntries(entries);
}

/** A grant nested under its own key, e.g. `{ at, version }` under `unboundCloudConsent`. */
function nestedGrant(raw: unknown): CloudConsentGrant | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { at, version } = raw as { at?: unknown; version?: unknown };
  return currentGrant(at, version);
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
      nestedGrant(obj.unboundCloudConsent) ?? currentGrant(obj.cloudConsentGrantedAt, obj.cloudConsentVersion),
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
    ...(unbound ? { unboundCloudConsent: { at: unbound.at, version: unbound.version } } : {}),
  });
}

export function setChoice(
  pref: TranscriptionPreference,
  choice: TranscriptionChoice,
): TranscriptionPreference {
  return { ...pref, choice };
}

function newestConsents(
  consents: Readonly<Record<string, CloudConsentGrant>>,
): Readonly<Record<string, CloudConsentGrant>> {
  const entries = Object.entries(consents);
  if (entries.length <= MAX_CLOUD_CONSENTS) return consents;
  return Object.fromEntries(entries.sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_CLOUD_CONSENTS));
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
): TranscriptionPreference {
  const grant: CloudConsentGrant = { at, version: CLOUD_CONSENT_VERSION };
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
