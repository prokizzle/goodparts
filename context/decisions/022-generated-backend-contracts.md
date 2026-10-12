# Decision: Generate the mobile backend contracts

The admission manifest, ordered entry-stage keys, and account-deletion scope remain
backend-owned. A credential-free root script generates committed app copies; required
CI rejects any byte of drift, including documentation. The worker executes the same
ordered keys through a typed stage registry, and its tests verify each registered
stage's name.

Generated files keep Metro and the worker Docker build self-contained. No workspace,
shared lockfile, native dependency, or package script is needed. Direct imports across
surfaces would widen their build contexts for two small data contracts.

The Supabase journey ends at mapping, before non-fatal post-enrichment. The Firebase
fallback, which kept two extra stages, was removed in GOO-1082 (2026-10-12). Baseline progress follows the selected stage
order instead of maintaining another list of fractions.

Related: [Pipeline visibility](../intent/feature-pipeline-visibility.md).
The root contract inventory is [Decision 005](../../../../context/decisions/005-generated-cross-surface-copies.md).

## Status

- **Created**: 2026-09-20 (Phase: Intent)
- **Status**: Accepted
