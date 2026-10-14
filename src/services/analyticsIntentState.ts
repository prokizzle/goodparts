/**
 * The device's unsent analytics consent answers (GOO-969), pure. The outbox pattern of the cloud
 * grant (consentLedger.ts): the stored intent IS the queue, and its ledger key is derived from it,
 * so a resend is the same key and there is no second queue to fall out of step.
 *
 * One intent per account: the latest answer wins. A grant given with no account yet (the session
 * not minted when onboarding asked) is kept UNBOUND and goes to the first account synced, as the
 * cloud grant does (GOO-654). A revoke always has an account: the toggle that sends one needs it.
 *
 * `claimAsked` lists the accounts already asked again after a claim carried an anonymous grant
 * in (decision 034 drops a carried grant, so the app asks once, never at every launch).
 *
 * `revokedAt` keeps, per account, the server instant of the latest analytics revoke this device
 * saw recorded (revoke_analytics_consent's answer). A revoke that stamps no row still moves the
 * server's marker (profiles.analytics_revoked_at), which grant_consent orders grants against, and
 * no ledger row shows it: a re-enable is stamped after it, however slow the device clock runs.
 *
 * An answer that replaces this device's own revoke before the ledger recorded it (pending, in
 * flight, or its answer lost) does not erase it: the answer names it (`afterRevokes`, oldest first)
 * and the outbox sends each such revoke first, under its own client key, so the server says what
 * each did. Every off keeps its own key: a later off is never a resend of an earlier one, which
 * the server would replay without stamping a grant made elsewhere in between. Only the rows those
 * revokes stamped count as seen, and a grant is stamped past one only when the marker it replaced
 * was one the device knew of (`knownRevokeAt`, or an own revoke recorded since), never past an off
 * made elsewhere in between (withOwnRevokeRecorded).
 */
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

/** The key of a grant given before any account existed on the device. */
export const UNBOUND = '';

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

export function analyticsIntentFor(state: AnalyticsIntents, key: string): AnalyticsIntent | null {
  return state.intents[key] ?? null;
}

export function withAnalyticsIntent(state: AnalyticsIntents, key: string, intent: AnalyticsIntent): AnalyticsIntents {
  return { ...state, intents: { ...state.intents, [key]: intent } };
}

/**
 * Clears `key`'s intent if it is still the one made at `at` (and of `kind`, when given); a newer
 * answer stays, even one made in the same millisecond.
 */
export function withoutAnalyticsIntent(
  state: AnalyticsIntents,
  key: string,
  at: number,
  kind?: AnalyticsIntent['kind'],
): AnalyticsIntents {
  const current = state.intents[key];
  if (current?.at !== at || (kind !== undefined && current.kind !== kind)) return state;
  const { [key]: _removed, ...rest } = state.intents;
  return { ...state, intents: rest };
}

/** The unbound grant goes to `uid`, unless `uid` already answered, which is the newer answer. */
export function bindUnboundAnalyticsGrant(state: AnalyticsIntents, uid: string): AnalyticsIntents {
  const unbound = state.intents[UNBOUND];
  if (!unbound) return state;
  const { [UNBOUND]: _bound, ...rest } = state.intents;
  return { ...state, intents: state.intents[uid] ? rest : { ...rest, [uid]: unbound } };
}

type AnalyticsGrant = Extract<AnalyticsIntent, { kind: 'grant' }>;
export type AnalyticsRevoke = Extract<AnalyticsIntent, { kind: 'revoke' }>;

/** A grant of an analytics text other than `current`: the server refuses it once that text retires. */
function isOutdatedGrant(intent: AnalyticsIntent | undefined, current: string): intent is AnalyticsGrant {
  return intent?.kind === 'grant' && intent.version !== current;
}

/**
 * `key`'s unsent answer, unless it is a grant of a text other than `current` (GOO-1102): that one
 * is never sent (withoutOutdatedAnalyticsGrants), so it is no answer.
 */
export function analyticsIntentOfText(state: AnalyticsIntents, key: string, current: string): AnalyticsIntent | null {
  const intent = analyticsIntentFor(state, key);
  return isOutdatedGrant(intent ?? undefined, current) ? null : intent;
}

/**
 * Every unsent grant of a text other than `current` dropped (GOO-1102, decision 039). It attested
 * words that do not name what this build sends, and grant_consent refuses it once that text
 * retires, so kept it would be resent forever and read as On while nothing was sent. The person
 * is asked again instead. Own revokes it waited behind are kept: the latest becomes the answer,
 * resent under its own client key, with the earlier ones still before it.
 */
export function withoutOutdatedAnalyticsGrants(state: AnalyticsIntents, current: string): AnalyticsIntents {
  const outdated = Object.keys(state.intents).filter((key) => isOutdatedGrant(state.intents[key], current));
  if (outdated.length === 0) return state;
  const intents = Object.fromEntries(
    Object.entries(state.intents).flatMap(([key, intent]): [string, AnalyticsIntent][] => {
      if (!isOutdatedGrant(intent, current)) return [[key, intent]];
      const revokes = ownRevokesBefore(intent);
      const last = revokes[revokes.length - 1];
      return last === undefined ? [] : [[key, { kind: 'revoke', at: last, ...withAfterRevokes(revokes.slice(0, -1)) }]];
    }),
  );
  return { ...state, intents };
}

/** What a grant made now is ordered against. */
export interface AnalyticsGrantInput {
  readonly now: number;
  readonly version: string;
  readonly channel: AnalyticsConsentChannel;
  /** The revoked rows the last ledger answer shows, and the latest of their instants. */
  readonly seen: { readonly ids: readonly number[]; readonly latestAt: number | null };
  /**
   * GOO-1015: the newest server revoke instant (ms) that answer shows, its off marker included;
   * null for none, undefined when it did not say.
   */
  readonly seenAt?: number | null;
}

/** The ledger's idempotency key for this device's revoke: a resend of it replays its answer. */
export function analyticsRevokeClientKey(revoke: AnalyticsRevoke): string {
  return `analytics-revoke:${revoke.at}`;
}

/** This device's own revokes `intent` waits behind, oldest first. */
export function ownRevokesBefore(intent: AnalyticsIntent | null): readonly number[] {
  return intent?.afterRevokes ?? [];
}

/** `key`'s own revokes the ledger has not recorded yet, oldest first, at most MAX_OWN_REVOKES. */
function unrecordedRevokes(state: AnalyticsIntents, key: string): readonly number[] {
  const current = state.intents[key] ?? null;
  const before = ownRevokesBefore(current);
  return (current?.kind === 'revoke' ? [...before, current.at] : before).slice(-MAX_OWN_REVOKES);
}

function withAfterRevokes(revokes: readonly number[]): { afterRevokes?: readonly number[] } {
  return revokes.length === 0 ? {} : { afterRevokes: revokes };
}

/**
 * The revoke `uid` gets now (GOO-969), under its own client key. The unrecorded revokes of this
 * device it replaces go first, each under its own key: had one landed, its answer is replayed and
 * nothing it did is lost, and this off still stamps whatever was granted since.
 */
export function newAnalyticsRevoke(state: AnalyticsIntents, uid: string, now: number): AnalyticsRevoke {
  return { kind: 'revoke', at: now, ...withAfterRevokes(unrecordedRevokes(state, uid)) };
}

/**
 * The grant `key` gets now (GOO-969). It is stamped after every revoke it is known to follow: those
 * the ledger showed, and the last one the server told this device it recorded, which may have
 * stamped no row. It replaces this device's unrecorded revokes without erasing them: they are sent
 * first (`afterRevokes`), and only what the server says they did is credited to the grant.
 */
export function newAnalyticsGrant(state: AnalyticsIntents, key: string, input: AnalyticsGrantInput): AnalyticsGrant {
  // The off marker it saw counts too (GOO-1015): an off that stamped no row is still one it follows.
  const floors = [input.seen.latestAt, state.revokedAt[key] ?? null, input.seenAt ?? null]
    .filter((ms): ms is number => ms !== null);
  const known = floors.length === 0 ? undefined : Math.max(...floors);
  const afterRevokes = unrecordedRevokes(state, key);
  return {
    kind: 'grant',
    at: known === undefined ? input.now : Math.max(input.now, known + 1),
    version: input.version,
    channel: input.channel,
    seenRevokes: [...input.seen.ids],
    ...withAfterRevokes(afterRevokes),
    ...(known === undefined ? {} : { knownRevokeAt: known }),
    ...(input.seenAt === undefined ? {} : { seenRevokeAt: Math.max(input.seenAt ?? 0, state.revokedAt[key] ?? 0) }),
  };
}

/** What this device's revoke did, as the server answered, in ms. */
export interface OwnRevokeAnswer {
  /** When it took force; null when unreadable. */
  readonly atMs: number | null;
  /** The marker it replaced: null for none, NaN when unreadable (never one the device knew). */
  readonly previousMs: number | null;
  readonly stampedIds: readonly number[];
}

function union(a: readonly number[], b: readonly number[]): number[] {
  return [...new Set([...a, ...b])];
}

function withoutOwnRevoke<T extends AnalyticsIntent>(intent: T, at: number): T {
  const { afterRevokes: _all, ...rest } = intent;
  return { ...rest, ...withAfterRevokes(ownRevokesBefore(intent).filter((ms) => ms !== at)) } as T;
}

/**
 * `grant` waited behind this device's revoke `sentAt`, which `answer` says the ledger recorded. The rows it
 * stamped count as seen. The grant is stamped past its instant only when the marker it replaced
 * was none, or one known when the grant was given (`knownRevokeAt`) or since recorded from this
 * device (`ownLatest`): any other was an off made elsewhere the grant did not see, and the server
 * orders the grant against it by the device's clock. No answer credits nothing.
 */
function orderedAfterOwnRevoke(
  grant: AnalyticsGrant,
  sentAt: number,
  answer: OwnRevokeAnswer | null,
  ownLatest?: number,
): AnalyticsGrant {
  const rest = withoutOwnRevoke(grant, sentAt);
  if (!answer) return rest;
  const known = Math.max(rest.knownRevokeAt ?? -Infinity, ownLatest ?? -Infinity, rest.seenRevokeAt ?? -Infinity);
  const followsOnlyIt = answer.previousMs === null || answer.previousMs <= known;
  const ordered = followsOnlyIt && answer.atMs !== null;
  const at = ordered ? Math.max(rest.at, (answer.atMs as number) + 1) : rest.at;
  // GOO-1015: its own revoke is one the grant has seen, so the server does not refuse it past it.
  // Not past an off made elsewhere in between: that one the grant did not see.
  const seenRevokeAt = ordered && rest.seenRevokeAt !== undefined
    ? { seenRevokeAt: Math.max(rest.seenRevokeAt, answer.atMs as number) }
    : {};
  return { ...rest, at, seenRevokes: union(rest.seenRevokes ?? [], answer.stampedIds), ...seenRevokeAt };
}

/**
 * This device's revoke `sent` is recorded for `uid` (GOO-969), with `answer` (null when it could
 * not be read). It leaves the outbox, or the list of own revokes a newer answer waits behind; a
 * grant waiting behind it is ordered after it (orderedAfterOwnRevoke); its server instant is kept.
 */
export function withOwnRevokeRecorded(
  state: AnalyticsIntents,
  uid: string,
  sent: AnalyticsRevoke,
  answer: OwnRevokeAnswer | null,
): AnalyticsIntents {
  const cleared = withoutAnalyticsIntent(state, uid, sent.at, 'revoke');
  const current = cleared.intents[uid] ?? null;
  const settled =
    current === null || !ownRevokesBefore(current).includes(sent.at)
      ? cleared
      : withAnalyticsIntent(
          cleared,
          uid,
          current.kind === 'grant'
            ? orderedAfterOwnRevoke(current, sent.at, answer, state.revokedAt[uid])
            : withoutOwnRevoke(current, sent.at),
        );
  const atMs = answer?.atMs ?? null;
  const known = settled.revokedAt[uid];
  if (atMs === null || (known !== undefined && known >= atMs)) return settled;
  return { ...settled, revokedAt: { ...settled.revokedAt, [uid]: atMs } };
}

/** The ledger's idempotency key for a grant. */
export function analyticsClientKey(intent: Extract<AnalyticsIntent, { kind: 'grant' }>): string {
  return `analytics:${intent.version}:${intent.at}`;
}

export function claimAskedFor(state: AnalyticsIntents, uid: string): boolean {
  return state.claimAsked.includes(uid);
}

export function withClaimAsked(state: AnalyticsIntents, uid: string): AnalyticsIntents {
  return claimAskedFor(state, uid) ? state : { ...state, claimAsked: [...state.claimAsked, uid] };
}
