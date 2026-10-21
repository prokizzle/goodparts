/** The persisted versioned shape for the device's unsent analytics consent answers (GOO-969). */
export type AnalyticsConsentChannel = 'app_onboarding' | 'app_settings';

export type AnalyticsIntent =
  | {
      readonly kind: 'grant';
      readonly at: number;
      readonly version: string;
      readonly channel: AnalyticsConsentChannel;
      /**
       * The analytics ledger rows the person had seen revoked when they gave it (GOO-969). A
       * revoke not among them came after the grant, whatever the clocks say: the grant is dropped.
       * Absent: none seen.
       */
      readonly seenRevokes?: readonly number[];
      /** This device's own revokes it replaced unrecorded, oldest first: sent before it. */
      readonly afterRevokes?: readonly number[];
      /** The latest server revoke instant (ms) the device knew of when it was given. */
      readonly knownRevokeAt?: number;
      /**
       * GOO-1015: the newest server revoke instant (ms) its maker had seen, rows and off marker
       * alike, 0 for none; sent with it, and the server refuses it past any newer account_holder
       * revoke. Absent when the ledger answer it was made from did not say: the server then checks
       * timestamps alone.
       */
      readonly seenRevokeAt?: number;
    }
  | {
      readonly kind: 'revoke';
      readonly at: number;
      /** This device's own revokes it replaced unrecorded, oldest first: sent before it. */
      readonly afterRevokes?: readonly number[];
    };

export interface AnalyticsIntents {
  readonly intents: Readonly<Record<string, AnalyticsIntent>>;
  readonly claimAsked: readonly string[];
  /** Per account, in ms: the latest analytics revoke the server told this device it recorded. */
  readonly revokedAt: Readonly<Record<string, number>>;
}

export const EMPTY_ANALYTICS_INTENTS: AnalyticsIntents = { intents: {}, claimAsked: [], revokedAt: {} };

const CHANNELS: ReadonlySet<string> = new Set<AnalyticsConsentChannel>(['app_onboarding', 'app_settings']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInstant(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** The most own unrecorded revokes an answer keeps; an older one is dropped (fail closed). */
export const MAX_OWN_REVOKES = 8;

/** `record.afterRevokes` as instants, as an object to spread; nothing when there are none. */
function afterRevokesField(record: Record<string, unknown>): { afterRevokes?: readonly number[] } {
  const value = record.afterRevokes;
  if (!Array.isArray(value)) return {};
  const instants = value.filter(isInstant).slice(-MAX_OWN_REVOKES);
  return instants.length === 0 ? {} : { afterRevokes: instants };
}

/** `record[field]` when it is an instant, as an object to spread; nothing otherwise. */
function instantField<K extends string>(record: Record<string, unknown>, field: K): Partial<Record<K, number>> {
  const value = record[field];
  return isInstant(value) ? ({ [field]: value } as Record<K, number>) : {};
}

function toIntent(value: unknown): AnalyticsIntent | null {
  if (!isRecord(value) || !isInstant(value.at)) return null;
  if (value.kind === 'revoke') return { kind: 'revoke', at: value.at, ...afterRevokesField(value) };
  if (value.kind !== 'grant') return null;
  if (typeof value.version !== 'string' || typeof value.channel !== 'string' || !CHANNELS.has(value.channel)) {
    return null;
  }
  const grant = {
    kind: 'grant',
    at: value.at,
    version: value.version,
    channel: value.channel as AnalyticsConsentChannel,
    ...afterRevokesField(value),
    ...instantField(value, 'knownRevokeAt'),
    ...instantField(value, 'seenRevokeAt'),
  } as const;
  if (!Array.isArray(value.seenRevokes)) return grant;
  return { ...grant, seenRevokes: value.seenRevokes.filter((id): id is number => Number.isSafeInteger(id)) };
}

function parseIntents(value: unknown): Record<string, AnalyticsIntent> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) => {
      const intent = toIntent(entry);
      return intent ? [[key, intent] as const] : [];
    }),
  );
}

function parseRevokedAt(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => Number.isFinite(entry[1])),
  );
}

/** What storage held. Anything unreadable is no intent: never a grant this device did not make. */
export function parseAnalyticsIntents(raw: string | null): AnalyticsIntents {
  if (raw === null) return EMPTY_ANALYTICS_INTENTS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_ANALYTICS_INTENTS;
  }
  if (!isRecord(parsed) || parsed.v !== 1) return EMPTY_ANALYTICS_INTENTS;
  const claimAsked = Array.isArray(parsed.claimAsked)
    ? parsed.claimAsked.filter((uid): uid is string => typeof uid === 'string')
    : [];
  return { intents: parseIntents(parsed.intents), claimAsked, revokedAt: parseRevokedAt(parsed.revokedAt) };
}

export function serializeAnalyticsIntents(state: AnalyticsIntents): string {
  return JSON.stringify({ v: 1, intents: state.intents, claimAsked: state.claimAsked, revokedAt: state.revokedAt });
}
