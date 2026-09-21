# 026 — Bound journal bootstrap without trusting late results

GOO-529: a hung auth, pending-merge or journal read must not leave startup loading forever.
Use the existing `withStoreTimeout` for one 15-second budget covering the whole bootstrap.
Timeout enters the existing load-error/Retry state; it is not an unreadable secure session.

A timeout does not cancel native auth or a server-side merge. Each bootstrap owns a local
active flag and a generation. Check it after awaited work and pass the guard to its journal
load so a late success/failure cannot mutate the store. Existing session scopes still guard
account changes. New initialization supersedes older attempts, including their timeout errors.
A session change while a failing bootstrap waits restarts against the current session, as the
existing success path does. Merge claim persistence and its retry mechanism remain authoritative;
a timeout never proves that a claim committed or failed.
