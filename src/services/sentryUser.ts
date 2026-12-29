import type { Event, User } from '@sentry/core';

/**
 * The id Sentry groups GoodParts events by (GOO-1016).
 *
 * Sentry never receives the Supabase uid. Every app shares one sign-in, so a raw uid on events
 * would let one person's Sentry data be joined across GoodParts, BecomingOne, Simple Rituals and
 * the other apps on the project. What it gets instead is a random id minted on this device for
 * GoodParts alone: `gp-` and 32 hex digits, so it can never be mistaken for a uid. It is not
 * derived from the uid in any way, so nothing outside this install can map one to the other.
 *
 * Lifetime: stable for one account on one install, so per-user grouping keeps working across
 * launches. A different uid gets a fresh id, so two accounts used on one device are not linked
 * through this id; signing out clears the user at once, so JS events after sign-out carry no id.
 * Native events with no user set (every cold launch until this id resolves, signed out, or mid
 * account change) get the native SDK's own per-install installation id instead (iOS and Android),
 * and release-health sessions carry that installation id as `did` always, whatever user is set:
 * random and app-scoped, but shared by every account on the install. The
 * record holds the uid it was minted for only to tell those cases apart; it stays on the device.
 * One slot, not a map: A -> B -> A gives A a new id, which costs only some grouping.
 *
 * Whatever `Sentry.setUser` is given is copied to the native scope, where native crash reports
 * and release-health sessions read it without passing through `beforeSend`. So the value set here
 * has to be safe already; `scrubEventUser` below is a backstop for JS events only.
 *
 * No storage import here: sentry.ts reads `currentSentryUserId` and is imported almost everywhere,
 * so the AsyncStorage wiring lives in sentryUserBinding.ts.
 */
export const SENTRY_USER_ID_KEY = 'goodparts:sentry-user-id';

const ID_PREFIX = 'gp-';
const ID_BYTES = 16;
const ID_PATTERN = /^gp-[0-9a-f]{32}$/;

export type SentryUserIdStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

type RandomSource = {
  randomUUID?: () => string;
  getRandomValues?: <T extends Uint8Array>(bytes: T) => T;
};

type StoredSentryUserId = { id: string; owner: string };

let currentId: string | null = null;

/** Whether `value` has the shape of an id this module mints. */
export function isSentryUserId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

/**
 * A fresh random id. Hermes may or may not expose Web Crypto, and the app ships no crypto module
 * (adding one would move the Expo fingerprint), so it falls back to `Math.random`: the id is a
 * pseudonym that only has to be unique enough to group by, not a secret.
 */
export function generateSentryUserId(
  source: RandomSource | undefined = (globalThis as { crypto?: RandomSource }).crypto,
  random: () => number = Math.random,
): string {
  if (typeof source?.randomUUID === 'function') {
    return ID_PREFIX + source.randomUUID().replace(/-/g, '').toLowerCase();
  }
  const bytes = new Uint8Array(ID_BYTES);
  if (typeof source?.getRandomValues === 'function') {
    source.getRandomValues(bytes);
  } else {
    for (let i = 0; i < ID_BYTES; i++) bytes[i] = Math.floor(random() * 256);
  }
  return ID_PREFIX + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseStored(raw: string | null): StoredSentryUserId | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { id, owner } = parsed as Partial<StoredSentryUserId>;
    return isSentryUserId(id) && typeof owner === 'string' ? { id, owner } : null;
  } catch {
    return null;
  }
}

/**
 * The id for `uid` on this install: the stored one if it was minted for `uid`, otherwise a new one,
 * stored for next time. Never rejects. Storage that cannot be read or written costs only stability
 * across launches; the id returned is still random and still not the uid.
 */
export async function sentryUserIdFor(
  uid: string,
  storage: SentryUserIdStorage,
  generate: () => string = generateSentryUserId,
): Promise<string> {
  const stored = parseStored(await storage.getItem(SENTRY_USER_ID_KEY).catch(() => null));
  if (stored?.owner === uid) return stored.id;
  const id = generate();
  await storage.setItem(SENTRY_USER_ID_KEY, JSON.stringify({ id, owner: uid })).catch(() => undefined);
  return id;
}

/** The app-scoped id currently set on Sentry, or null while signed out or still resolving. */
export function currentSentryUserId(): string | null {
  return currentId;
}

type UidStore = {
  getState(): { uid: string | null };
  subscribe(listener: (state: { uid: string | null }) => void): () => void;
};

export type BindSentryUserOptions = {
  store: UidStore;
  setUser: (user: User | null) => void;
  /** Must never reject; `sentryUserIdFor` does not. */
  resolveId: (uid: string) => Promise<string>;
};

/**
 * Keeps Sentry's user in step with the signed-in account, as an app-scoped id. Clears the user
 * synchronously on every uid change (sign-out included) before the new account's id resolves, so
 * no event in between carries the previous account's id. Returns the unsubscribe.
 */
export function bindSentryUser({ store, setUser, resolveId }: BindSentryUserOptions): () => void {
  let latest: string | null | undefined;
  let bound = true;

  const follow = (uid: string | null) => {
    if (uid === latest) return;
    latest = uid;
    currentId = null;
    setUser(null);
    if (uid === null) return;
    void resolveId(uid).then((id) => {
      if (!bound || latest !== uid) return;
      currentId = id;
      setUser({ id });
    });
  };

  follow(store.getState().uid);
  const unsubscribe = store.subscribe((state) => follow(state.uid));
  return () => {
    bound = false;
    unsubscribe();
  };
}

/**
 * Defence in depth for `beforeSend` (GOO-1016): an event's `user` survives only as exactly
 * `{ id }`, and only when that id is the app-scoped one currently set. Anything else, a uid that
 * leaked into `user.id`, an email or an IP address, is dropped with the whole `user`. App-only,
 * like the route-name step in sentry.ts, so the four shared scrubber copies stay identical.
 */
export function scrubEventUser<E extends Event>(event: E, allowedId: string | null): E {
  const { user } = event;
  if (user === undefined) return event;
  const allowed = allowedId !== null && user.id === allowedId;
  if (allowed && Object.keys(user).length === 1) return event;
  const { user: _dropped, ...rest } = event;
  return (allowed ? { ...rest, user: { id: allowedId } } : rest) as E;
}
