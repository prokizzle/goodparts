# 021 — Summary-only Session Prep generator

**Status:** Parked, 2026-09-25, by owner decision: do not build as specced
([GOO-602 comment](https://linear.app/feelingmindful/issue/GOO-602/10x-session-prep-packet-revocable-summary-only-share-for-therapy#comment-486a6f55)).
It was accepted for GOO-612 on 2026-09-20. Parent: GOO-602.

Every field in the packet is an AI inference, and its value depends on a therapist. Therapists wary
of AI may discount it or steer the client away from the app. Outside the app, its labels read as
AI self-diagnosis. It would also add a new way to share health data while GOO-572's legal sign-off
is open. Reopen only with evidence: interviews with 3-5 therapists, at least one IFS-skeptical
(GOO-399), asking for a structured artifact, or users repeatedly asking to share with their
therapist. If session prep returns, it starts private and user-written ("What do I want to bring to
session?"), from the user's own notes, named parts and quotes, with nothing AI-labelled exported.

The generator below (`src/services/sessionPrep.ts`) stays in the tree, unused. Removing it is the
owner's call (GOO-762). What follows is the design as accepted on 2026-09-20.

The generator lives in `src/services/sessionPrep.ts` and has no storage, network, model or
sharing effects. A future loader must read one account's complete aggregates for the requested
inclusive UTC calendar-date window. Each read carries its exact window, rows and completeness
flag; failed, truncated or differently scoped reads throw instead of producing a partial packet.
The entry count must come from that same complete read. A loaded feed page is not sufficient.

Only explicit summary fields are copied: part names, recorded stance labels, co-occurring
part names and open prompt text. No entry bodies, quotes, audio references, conversation text
or cumulative part profiles enter the output shape. The latter may describe entries outside
the requested window. Unknown stance labels remain absent, using `partStanceLabel`; chronological
recorded labels describe observations, never improvement, a score or a diagnosis.
Sparse stance history remains sparse. Counts are provenance, not a measure of progress (018).

Output contains all supplied parts and pairs, without silent top-N truncation, and a provenance
footer with the entry count and content exclusions. Markdown escapes embedded markup; PDF
renderers can use the same explicit structure. The caller previews the packet before sharing.
This does not implement hosted sharing, grants, revocation, a PDF engine or UI (GOO-611/614).
