# 024 — Recover a reflection whose subject was folded by an account merge

A proven account merge re-owns durable takes and records `mergedFrom`, but duplicate parts
and people can be folded into surviving IDs. The original subject then fails ownership
validation. The local WAV must remain recoverable.

On a `subject_not_owned` or `subject_not_owned_no_entry` rejection (plain or wrapped by
`fromPostgrestError` with SQLSTATE 42501), allow a queued,
unsubmitted take with a different nonempty `mergedFrom` and a part/person subject to
retry without the unavailable subject. Persist `subject: null` through the existing queue write chain, then show
an explicit failed-card notice explaining what Retry will do. Retry/relaunch uses the same
job ID, client key, audio path, owner, merge provenance and consent. No automatic retry loop
is added. Existing startup recovery can retry the durable take on relaunch.

Do not drop subjects on timeouts, unknown errors, unmerged takes, or stale job snapshots.
A failed persistence write retains the original subject and WAV. A concurrent discard must
not be undone. New entries use the ticket's supported free-entry fallback. An already-created failed server
entry retains its historical subject under the existing re-admission contract, but omitted
subject parameters allow its retry to succeed; preserving the original
link would require a server-maintained ID remap, which is outside this change.
