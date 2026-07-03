# Pre-submission blockers: Parts Management + Real Auth

**Date:** 2026-07-03
**Status:** Design approved (scope: full — OAuth + auto-dedup). Ready for staged build.

Two App-Store blockers. Both span the client (`goodparts`) and the Supabase
backend (`feeling-mindful-supabase`). The legacy Firebase backend
(`feeling-mindful-backend`) holds a portable merge/dedup algorithm to reference.

---

## Blocker 1 — Parts Management

### Today
`app/settings/parts.tsx` is browse-only and reuses the read-only `app/part/[id]`.
No mutation path exists client- or server-side (only `submit_entry` /
`seed_prompts` / `reanalyze_entry` RPCs; the worker only upserts parts). `parts`
RLS *does* grant authenticated insert/update/delete (owner-scoped), but rename
(canonical_name uniqueness) and merge (multi-table transactional) must be
security-definer RPCs.

### Data model (`public.parts`)
`id, user_id, name, canonical_name (UNIQUE(user_id, canonical_name)),
role_category, description, summary, frequency, color, first_seen, last_seen`.
`entry_parts.part_id` → SET NULL on delete (entries keep denormalized name/role);
`part_relationships` → CASCADE, `UNIQUE(user_id, source_part_id, target_part_id)`.

### Build

**Backend — new migration, 3 security-definer RPCs (template: `reanalyze_entry`):**
- `rename_part(p_part_id uuid, p_name text)` — recompute `canonical_name`
  (`canonicalize`/`stripRoleSuffix` equivalent in SQL); if it collides with the
  user's existing part → return a signal that the client should offer **merge**
  instead of failing on the unique constraint. Owner-scoped, `auth.uid()` guard.
- `delete_part(p_part_id uuid)` — delete owner's part; cascade already safe.
- `merge_parts(p_primary_part_id uuid, p_secondary_part_id uuid, p_name text,
  p_description text)` — port the legacy `performMerge` to plpgsql, in one
  transaction: re-point
  `entry_parts.part_id` secondary→primary, fold `part_relationships` (collapse
  `UNIQUE` collisions, drop self-loops), sum `frequency`, min `first_seen` / max
  `last_seen`, update primary name/canonical/description, delete secondary.
  Owner-scoped both parts.
- Grants: `revoke all … from public, anon; grant execute … to authenticated`.

**Backend — auto duplicate detection (port `findDuplicateParts`):**
- A `find_duplicate_parts` capability: candidate pairs via the existing
  `parts_knowledge_base` embeddings (HNSW cosine) pre-filter → LLM pair ranking
  (`chat`, reasoning off) → return ranked candidates with `suggestedName`.
  Deliver as a worker path (post-enrichment stage or an on-demand RPC that
  enqueues a job) writing `disambiguate` prompts (the `prompt_type` enum +
  `prompts.target_id_2` + `payload.suggestedName` scaffolding already exists).
  The client surfaces these as "These two look like the same part — merge?".

**Client:**
- New **dedicated management detail view** (`app/settings/part/[id].tsx` — NOT the
  read-only `/part/[id]`): part header + **Rename** (inline field → `rename_part`;
  on collision, prompt to merge), **Merge into…** (pick another part →
  `merge_parts`), **Delete** (confirm → `delete_part`).
- `supabase/journal.ts`: `renamePart` / `deletePart` / `mergeParts` (mirror
  `reanalyzeEntry`); store actions call the RPC then `loadAll()`.
- Parts screen: surface auto-dedup suggestions (a "⚠ possible duplicate" affordance
  that opens the merge flow).

---

## Blocker 2 — Real Auth (Apple + Google OAuth)

### Today
`src/services/accountAuth.ts` is an AsyncStorage **stub**; `app/settings/sign-in.tsx`
is fake Apple/Google pills. The real backend session is **anonymous Supabase**
(`signInAnonymously`, `src/supabase/config.ts:47`); all data is keyed on that uid.

### Critical constraint — preserve data via in-place upgrade (NATIVE sign-in)
A *new* sign-in changes `auth.uid()` and orphans every row (RLS
`user_id = auth.uid()`, `on delete cascade`). So auth must **upgrade the existing
anonymous user in place**, keeping the **same uid**.

Providers are configured for **native** sign-in (Apple/Google id tokens), not the
web-redirect OAuth flow. `linkIdentity` accepts a native id token
(`linkIdentity({ provider, token, access_token })`) — it links the provider
identity to the *current anonymous user*, so the uid is unchanged and all data
carries over (per Supabase anonymous-conversion docs). Do NOT use plain
`signInWithIdToken` for conversion — that switches to a separate user and orphans
the anonymous data.

Flow:
- **Anonymous + first sign-in** → `linkIdentity({ provider, token })` (native id
  token) → convert in place, same uid, data preserved.
- **Identity already linked to an account** (returning user / new device) → the
  linkIdentity call errors → fall back to `signInWithIdToken({ provider, token })`
  to sign into the existing account (the throwaway anon user is empty).
- `signOut()` → `supabase.auth.signOut()`.
- Requires **`enable_manual_linking = true`** in the Supabase project.

### Build

**Client (native id-token flow):**
- Rewrite `accountAuth.ts` → real Supabase: derive account state from
  `supabase.auth.getUser()` (identities), **native** id-token
  `linkIdentity({ provider, token, access_token })` for the anonymous upgrade with
  `signInWithIdToken` fallback when the identity already exists, and `signOut()` →
  `supabase.auth.signOut()` (currently only clears a flag).
- Build the sign-in/sign-up view in `app/settings/sign-in.tsx`: Apple + Google
  native buttons.
- Native sign-in libs to get the id tokens: `expo-apple-authentication` (Apple) +
  `@react-native-google-signin/google-signin` (Google). No web redirect/deep-link
  needed with the native token flow.
- Settings: account row + profile card driven by the real session, not the stub.

**Backend config (`feeling-mindful-supabase/supabase/config.toml`) + hosted:**
- `enable_manual_linking = true` (required for `linkIdentity`).
- Apple + Google providers configured for **native** (id-token) sign-in.
- Keep `enable_anonymous_sign_ins = true` (already required for the app to work).

### Status — client BUILT (slice 4)
Implemented: `src/supabase/auth.ts` (native token acquisition → `linkIdentity`
in-place upgrade with `signInWithIdToken` fallback → `updateUser` name), a
testable `accountAuth.ts` orchestrator (`deriveAccount` mapping, 100% covered),
the real `app/settings/sign-in.tsx` (official Apple + Google buttons), and a
store re-`initialize()` after sign-in/out. `expo-apple-authentication` +
`@react-native-google-signin/google-signin` installed; app.json wired
(`ios.usesAppleSignIn`, both config plugins). Ships once the config below is done
+ a dev-client rebuild (native modules).

### ⚠️ External steps the USER must complete before it works
1. **app.json:** replace `iosUrlScheme` placeholder
   `com.googleusercontent.apps.REPLACE_WITH_REVERSED_IOS_CLIENT_ID` with the real
   reversed iOS client ID from the Google console.
2. **Env vars** (`.env.local` / EAS): `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
   (the audience Supabase validates the id_token against) and
   `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`.
3. **Apple:** Sign in with Apple (native) — app-bound. ✅ (user enabled native)
4. **Google:** native Google Sign-In client (iOS) — id token audience. ✅ (native)
5. **Supabase dashboard (`leedktubqleobkmejral`):** Apple + Google providers on;
   **`enable_manual_linking = true`** (REQUIRED for the native `linkIdentity`
   in-place upgrade — without it the anon→permanent conversion fails); anonymous
   sign-ins on. No web redirect URLs needed for the native token flow.
6. **Dev-client rebuild:** `eas build --profile development` (native modules added).

---

## Sequencing (self-contained first)
1. **Parts backend RPCs** (rename/delete/merge) — no external deps → build + deploy.
2. **Parts client** (management view + wiring).
3. **Auto-dedup** (embeddings + LLM `findDuplicateParts` port) — backend + client surfacing.
4. **Auth client** (accountAuth rewrite + sign-in view + native OAuth) — build in
   parallel with the user's console/provider config; ships once providers are live.

Each slice is its own PR, babysat to merge; backend slices need a worker/migration
deploy. Auth can't fully ship until the external provider config (above) is done.
