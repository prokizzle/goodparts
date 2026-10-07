# 035 — Migrate session keys to the corrected iOS accessibility class

## Context

`expo-secure-store` only applies `keychainAccessible` when adding a keychain item. Updating
an existing item changes its value but leaves its original accessibility class unchanged.
Sessions written before the app switched to `AFTER_FIRST_UNLOCK` can therefore be unreadable
to background refresh while the device is locked, even after a successful foreground read.

The affected cohort is the unreleased TestFlight build, currently used only by the developer.
The migration must preserve the anonymous Supabase session because its uid owns the journal.

## Decision

Write current session chunks under a `v2` SecureStore key namespace. Reads prefer v2 and
fall back to the existing v1 namespace. When v1 is the only readable copy, write v2, read it
back and compare the complete value, then remove v1. If writing or verifying v2 fails, retain
v1 and serve the value for this launch.

Removal and the persisted-session probe cover both namespaces. Keep the existing presence
marker until both copies are gone; a partial removal must continue to fail closed through the
existing anonymous-account mint gate.

## Rationale

A versioned key forces SecureStore to add a new iOS item, which applies
`AFTER_FIRST_UNLOCK`. Write-verify-delete retains the only known-good session until the new
copy is proven readable and prevents a marker-present/blob-absent state from minting a second
anonymous account (GOO-490).

## Outcomes

- New writes use v2 keys with `AFTER_FIRST_UNLOCK`; reads finish v1 migration after verifying
  the v2 value. Read-back failure preserves v1 and serves its session for that launch.
- Sign-out, account deletion, and fresh-start removal sweep both versions before clearing the
  presence marker.
- Unit coverage verifies session identity, write/read/delete ordering, failed-write preservation,
  and existing unreadable-session protections. Device-level TestFlight verification remains.
