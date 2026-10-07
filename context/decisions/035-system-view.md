# 035 — System relationships use the evaluated read contract

**Status: Accepted 2026-10-06 (GOO-954).**

## Decision

Part detail shows at most three eligible relationships under “In your system”. The Parts
header opens a pushed system route with a grouped list. Reuse the owner-scoped RPCs and
client mapper from GOO-953. Only supportive edges currently pass the accepted evaluation;
show these under “Showing up together” with tentative support wording. Do not invent
protective or polarized relationships from supportive data or enable failed edge types.

Use distinct source-entry counts and date links, never model evidence quotes or strength.
The section is absent without eligible rows. The system route uses the same “Not enough
yet” state for empty and failed reads. Dismiss immediately and restore only that dismissal
on failure. Scope local loads and corrections to the account data generation and part;
refresh on focus so corrections on another screen are reflected.

No new dependency, native configuration, RPC, migration or environment variable is needed.
The app tolerates an unavailable RPC or missing app claim through the fail-safe empty state.
Device checks on iOS and Android remain required before release.

## Related

- [IFS Parts](../intent/feature-ifs-parts.md)
- [Testing strategy](011-testing-strategy.md)
- [Analytics register](018-analytics-register.md)
- [Backend eligibility decision](../../../../backend/context/decisions/028-system-view-relationship-eligibility.md)
- [Backend corrections decision](../../../../backend/context/decisions/029-system-relationship-corrections.md)
- [GOO-954](https://linear.app/feelingmindful/issue/GOO-954)

## Outcomes

- Typecheck, copy lint, Biome, all-platform bundle export, and the full 477-suite / 7,895-test
  coverage gate passed at 100%. Device validation remains pending; no native runtime inputs changed.
- Focus refresh also clears an earlier correction-failure notice; a hook regression covers it.
- Initial focus uses the mount read; subsequent focus refreshes once. The existing screen seam
  also asserts the part ID passed to the relationship section.
