# Per-token, durable merge-claim storage — design

**Tickets:** GOO-582 (durable, bounded claim writes) and GOO-579 (one claim slot)
**Date:** 2026-09-18
**Status:** approved design, pending implementation

## Problem

When an anonymous user signs in to an existing account, the app mints a **merge claim**: a
one-hour server token that later moves the anonymous journal into that account. The claim
lives on the device until it is redeemed. Two defects in how it is stored can lose a journal.

**GOO-579: one slot.** A claim is stored across four keys that hold exactly one claim:

| Key | Holds |
|---|---|
| `goodparts.pendingMergeClaim` | the token |
| `goodparts.pendingMergeClaimDestination` | the destination uid, or `'unbound'` |
| `goodparts.pendingMergeClaimSource` | the source uid (advisory, Sentry tagging) |
| `goodparts.pendingMergeClaimOrigin.v1` | `{ v, token, sourceUid }`, the proof used to re-own queued takes (GOO-526) |

Anonymous A signs in to B, the merge defers, and the claim is held for B. The user signs out,
journals as a new anonymous A2, and signs in to C. Minting A2's claim overwrites A's, so A's
journal can no longer be merged by anyone, although its claim was still valid.

**GOO-582: writes that are not durable.** All four keys go through `secureSessionStorage`
(`src/supabase/secureStorage.ts`), which never throws because it sits under sign-in. A failed
SecureStore write is kept in a module-level memory cache (`keystore-error`,
`interaction-denied`) or in plaintext AsyncStorage (`unavailable`), and `getItem` then serves
that copy. So:

- the mint's read-backs of the token and the unbound marker can pass on a memory-only value
  that vanishes when the process dies;
- the source, origin and post-switch destination writes are not read back at all;
- no storage call has a deadline, so a native call that never settles holds the claim gate.

Both halves live in coverage-excluded files: the mint and redeem sequencing is inline in
`src/supabase/auth.ts`, and the adapter is `src/supabase/secureStorage.ts`.

## Decisions taken

- **A full store refuses the sign-in.** At most `MAX_PENDING_CLAIMS = 4` live claims are
  kept. When all four are still live, a new mint throws the existing
  `AnonymousDataWouldBeLostError`, and the sign-in is refused until an older claim redeems or
  expires. A journal is never dropped silently.
- **Durable means SecureStore only.** A claim write counts only once SecureStore itself
  returns the value on a direct read-back, within a deadline. The memory cache and the
  AsyncStorage fallback never count. A write that is not durable refuses the sign-in. The
  token never sits in plaintext.
- **One versioned record, not one key per token.** The whole list is one SecureStore value,
  so a claim's token, destination, source and origin can never be paired inconsistently
  (GOO-582's last ask). Four claims come to about 1 KB, under `MAX_CHUNK_BYTES` (1600), so
  each write is one native call and never chunked.

## Design

### 1. `src/services/claimSecureStore.ts`: durable storage

Calls `expo-secure-store` directly, with the same keychain options as `secureStorage.ts`
(`AFTER_FIRST_UNLOCK`). `STORE_OPTIONS` is exported from `secureStorage.ts` and imported
here, not copied, so `secureStoreOptionsContract.test.ts` keeps guarding one definition.

```ts
export type DurableWrite = 'durable' | 'not-durable';
export type ClaimRead = { readonly ok: true; readonly value: string | null } | { readonly ok: false };

export interface ClaimSecureStore {
  write(key: string, value: string): Promise<DurableWrite>;
  read(key: string): Promise<ClaimRead>;
  remove(key: string): Promise<DurableWrite>;
}

export function createClaimSecureStore(native: NativeSecureStore, deadlineMs?: number): ClaimSecureStore;
```

- `write` sets the value, then reads it back through SecureStore and compares. A throw, a
  mismatch, or either call missing the deadline returns `'not-durable'`.
- `read` returns `{ ok: false }` on a throw or a missed deadline, never a cached value.
- `remove` deletes, then reads back and expects `null`.
- `native` is `{ setItemAsync, getItemAsync, deleteItemAsync }`, injected so the module is
  fully unit-tested. `deadlineMs` defaults to `CLAIM_STORAGE_DEADLINE_MS`. The implementation
  plan sets its value against `SIGN_IN_STEP_TIMEOUT_MS` (20 s) so that a mint's storage steps
  fit inside one sign-in step.
- Failures are reported the way `reportSecureFailure` does, without the value.

### 2. `src/services/pendingMergeClaims.ts`: pure list logic

```ts
export interface PendingMergeClaim {
  readonly token: string;
  readonly sourceUid: string | null; // null only for a migrated claim with no provable source
  readonly destination: string; // a uid, or UNBOUND_CLAIM_DESTINATION
  readonly mintedAt: number;     // epoch ms, client clock
}

export const PENDING_MERGE_CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1';
export const MAX_PENDING_CLAIMS = 4;

export function parsePendingClaims(raw: string | null): readonly PendingMergeClaim[];
export function serializePendingClaims(list: readonly PendingMergeClaim[]): string;
export function addPendingClaim(list, claim, now): { full: true } | { full: false; list };
export function bindPendingClaim(list, token, uid): readonly PendingMergeClaim[];
export function removePendingClaim(list, token): readonly PendingMergeClaim[];
export function redeemableClaims(list, session): readonly { claim; verdict }[];
```

- `parse` takes `{ v: 1, claims: [...] }`. An entry with a bad token, uid, destination or
  timestamp is dropped and the rest are kept; a wrong version or malformed JSON yields `[]`.
  Tokens are unique: a duplicate keeps the first entry.
- `add` first prunes claims older than the client TTL estimate (`CLAIM_CLIENT_TTL_MS`: the
  server's one hour plus the retry margin `mergeClaimRetry` already allows, about 64
  minutes), then refuses with `{ full: true }` if `MAX_PENDING_CLAIMS` live claims remain.
  Pruning is a local estimate only; the server's `merge_claim_ttl()` stays the authority.
- `redeemableClaims` applies the existing `pendingClaimVerdict` destination rule
  (`anonymousDataGuard.ts`, GOO-557) to each claim and returns them oldest first. A claim
  bound to another account is held untouched for that account, exactly as today.
- Everything returns new arrays; nothing mutates its input.

### 3. `src/supabase/auth.ts`

**Mint** (`signInToExistingAccount`):

1. Create the claim (unchanged).
2. Read the store; on `{ ok: false }` refuse the sign-in.
3. `addPendingClaim` with destination `'unbound'`. `{ full: true }` refuses the sign-in.
4. `write` the list. `'not-durable'` refuses the sign-in (`AnonymousDataWouldBeLostError`).
   This single write replaces the separate token, source, origin and unbound-marker writes
   and their read-backs.
5. Switch the session (unchanged).
6. `bindPendingClaim` to the new user id and `write`. This write is now confirmed. If it is
   not durable, the claim stays unbound in storage, which the destination rule already
   treats safely: an unbound claim redeems only for a proven permanent session matching the
   expected uid.
7. Redeem.

On a failure after step 4, only this claim is removed (`removePendingClaim` plus `write`),
never the others.

**Redeem** (`redeemPendingMergeClaim`, under the existing claim gate): read the store, run
`redeemableClaims`, and redeem those claims one at a time, oldest first, re-checking
`isStillCurrent()` before each. Each outcome is handled exactly as today (`mergeClaimOutcome`,
`claimTokens.settleAndClear`), except that "clear" removes only that claim's token. A claim
bound elsewhere is skipped. The gate is held for the whole pass, so sign-in, bootstrap and
foreground retry still never race.

**`failedSwitchError`:** rebinds or removes the one token involved, not the whole store.

**`clearMergeClaim()`** becomes `removeClaim(token)`. The only remaining clear-all is inside
the migration.

**`hasPendingMergeClaim()`** answers "any claim in the list".

### 4. Migration from the four legacy keys

An install can be mid-claim when this ships as an OTA update. On the first store read
(`loadPendingClaims`), if `goodparts.pendingMergeClaim` exists:

1. Read the four legacy keys through `secureSessionStorage`, where they were written.
2. Build one claim from them. The source comes from the origin record when it matches the
   token, otherwise from the advisory source key; with neither, the claim is kept with
   `sourceUid` unknown and redeemed without re-owning takes, as today. `mintedAt` is set to
   now, which is conservative: the server's TTL still decides.
3. Add it to the new list and `write`. Only after a durable write are the four legacy keys
   removed. A failed migration leaves them in place, and the next read tries again.

Migration lives in `pendingMergeClaims.ts` as a pure function
(`claimFromLegacyKeys(values) → PendingMergeClaim | null`) plus a small step in `auth.ts`.
The legacy key constants stay only for this path. They can be removed in a later release,
once no install can still be running a build older than this one; that is a follow-up, not
part of this change.

### 5. `mergedTakeOwners.ts`

The origin proof moves into the claim record: the redeeming claim's `sourceUid` feeds
`mergedTakeOwnerFor` directly. `MERGE_CLAIM_ORIGIN_KEY`, `encodeClaimOrigin` and
`claimOriginSource` remain only for the migration read. The separate AsyncStorage list
`goodparts.transcriptionQueue.mergedOwners.v1` is unchanged.

## Testing

- `claimSecureStore.test.ts`: durable write; a mismatched read-back; a throw on set, on get
  and on delete; each call missing its deadline (fake timers); `read` never returning a
  cached value; `remove` confirmed by a `null` read-back. 100% coverage.
- `pendingMergeClaims.test.ts`: round trip; each malformed-entry kind dropped alone; a wrong
  version; duplicate tokens; `add` pruning expired claims before counting; exactly four live
  claims giving `{ full: true }`; bind and remove by token only; `redeemableClaims` ordering
  and its reuse of `pendingClaimVerdict` (a claim bound elsewhere is held); legacy conversion
  with origin, with only a source, and with neither. 100% coverage.
- **A harness for the `auth.ts` sequencing**, which sits outside the coverage gate, in the
  style of `recordingDiscardRace.test.ts`: a fake native SecureStore and fake RPCs, with the
  real gate, store and list logic. Cases:
  - GOO-579's scenario: a claim deferred for B, then a second mint for C. Both claims are
    stored and each redeems only for its own account.
  - A mint whose write is not durable (the fake keychain refuses; separately, the fake never
    settles) refuses the sign-in and leaves the earlier claims intact.
  - A fifth live claim refuses the sign-in.
  - A migration from the four legacy keys, and a failed migration that leaves them in place.
  - A redeem pass over two claims where the first fails with `kept`: the second is still
    attempted, and the first is still stored.
- A static-source contract test asserting that `auth.ts` no longer writes any
  `MERGE_CLAIM_*` legacy key through `secureSessionStorage` except in the migration.
- The full suite, `npm run typecheck`, and an unchanged Expo fingerprint (no new dependency:
  `expo-secure-store` is already installed).

## Out of scope

- **GOO-580:** `deleteAccount` (and sign-out) leaving a claim behind. With per-token
  removal this becomes a small change against the new store, done as its own ticket.
- Server-side changes. The claim RPCs and the one-hour TTL are unchanged.
- The auth session's own storage (`secureSessionStorage`) keeps its never-throw design.
