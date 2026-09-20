# 021 — Summary-only Session Prep generator

**Status:** Accepted for GOO-612, 2026-09-20. Parent: GOO-602.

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
