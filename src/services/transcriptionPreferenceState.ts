import {
  MAX_CLOUD_CONSENTS,
  grantConsentForDisclosure,
  restoreGrantForDisclosure,
} from './cloudConsentState';

/** The cloud disclosure a grant was given against; bump it when `CLOUD_DISCLOSURE_TEXT` changes. */
export const CLOUD_CONSENT_VERSION = '2026-10-08.2';

// Keep the original import surface stable while consent state has its own home.
export {
  MAX_CLOUD_CONSENTS,
  bindUnboundConsent,
  cloudConsentFor,
  dropGrant,
  markGrantRecorded,
  takeHasCloudConsent,
  unrecordedGrantFor,
} from './cloudConsentState';

export type TranscriptionChoice = 'cloud' | 'onDevice';

/** Where a cloud grant was given, as recorded by the server consent ledger (GOO-893). */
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

/** Stamp a grant with the disclosure version pinned to the app's storage contract. */
export function grantConsent(
  pref: TranscriptionPreference,
  uid: string | null,
  at: number,
  channel?: ConsentChannel,
): TranscriptionPreference {
  return grantConsentForDisclosure(pref, uid, at, CLOUD_CONSENT_VERSION, channel);
}

/** Restore a server-acknowledged grant using the disclosure version pinned to app storage. */
export function restoreGrant(pref: TranscriptionPreference, uid: string, at: number): TranscriptionPreference {
  return restoreGrantForDisclosure(pref, uid, at, CLOUD_CONSENT_VERSION);
}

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

/** The owner a queued take carries, and the anonymous account a proven merge moved it from. */
export interface TakeConsentOwner {
  readonly uid?: string | null;
  readonly mergedFrom?: string;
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
