# Android — Google Play release runbook

Written for GOO-495 from the 2026-08-19 Android readiness audit (tracker GOO-504). Nothing
here existed before; the iOS path is documented across `AGENTS.md`, `CLAUDE.md` and
Decision 008, and Android had inherited its commands without its checks.

**Status (verified 2026-09-16 against the Play Developer API — `node scripts/play-status.mjs`,
run from the repo root):** On iOS, version 1.0 (build 96) is **waiting for App Store review** —
the first submission was rejected on 2026-07-16 and resubmitted on 2026-09-16. Nothing is in
production on either store. On Android the account holds **15 uploaded AABs**; **vC15** sits on
**internal** as a `completed` release and on **closed testing** (`alpha`) as a **`draft` that was
never rolled out**. The production track still holds a release shell with no versionCode — no
production-track submission has ever been made.

That draft is still the whole story. It is now the SECOND time this has happened: the
2026-09-13 entry below recorded vC14 stopping at an un-rolled-out closed-testing draft, and
vC15 did the same. It went unseen because `scripts/play-status.mjs` — the one tool that can see
it — resolved its service-account path against the CWD rather than the app root, so from the
repo root it reported the key as missing and the whole Play state as unreadable (fixed under
GOO-488; the path is now anchored to the script's own location).

A draft release reaches no testers, so nothing has been tested on that track — but the 14-day
concern that used to sit here does **not** apply: this is an organisation account and is exempt
(§6). Android's distance from production is a rollout, not a fortnight. Until the draft is
rolled out or discarded, no doc in this repo should claim the app "is in closed testing".

**vC15 should not be the one promoted.** It was cut from `68196770`, which predates #398 — the
commit that added `expo-web-browser` and moved the Android fingerprint from `306d30b9…` to
`7ac9243084d390ff9292d854452fc418d0c92128`. vC15 therefore cannot receive the current production
OTA, exactly as vC12 could not. **vC16**, cut from `6af8c1e7`, is the first Android binary at the
current fingerprint and is the candidate to promote.

The vC12 history below is retained because it explains the stranded OTA channel, but vC14 is
the candidate that retires it — see GOO-488 and [008-ota-runtime-version](../context/decisions/008-ota-runtime-version.md).

Tester membership could not be verified from here: the Play API exposes tester *Google Groups*
and no track has any configured, while the email tester list is Console-only. Check Play
Console → Closed testing → Testers before reading anything into the 12-tester requirement.

## 1. Tracks, EAS profiles, channels

| Play track | Purpose | EAS build profile | Update channel | Submit |
|---|---|---|---|---|
| Internal testing | Smoke test the exact AAB, up to 100 testers, no review | `internal` (`eas.json`) | `production` | `eas submit --profile internal --platform android` (`submit.internal` targets the internal track) |
| Closed testing | Pre-launch report, license testers, the 12-tester requirement | promote from internal in Play Console | same binary | Play Console → Releases → Closed testing → Promote |
| Production | Public | `production` | `production` | Play Console → Promote, or `eas submit --profile production --platform android` (creates a **draft** — see below) |

Promotion path is **internal → closed → production**, always promoting the *same* AAB so the
binary the pre-launch report and testers exercised is the one that ships.

**Channel note.** The `internal` build profile rides update channel **`production`**
(decided under GOO-488, 2026-08-19): internal-track builds are release candidates built from
the production environment, and the only OTA publisher
(`.eas/workflows/publish-production-update.yml`) targets `production`. The profile previously
pinned channel `internal` — a channel nothing ever published to — and since the channel is
baked into the AAB manifest at prebuild, vC12 shipped permanently unreachable by OTA. That
binary stays stranded (its channel cannot be changed); the EAS `internal` channel is left in
place so vC12's update requests keep answering empty rather than erroring. Do not reintroduce
a per-profile channel without a publisher for it — `easSubmitContract.test.ts` pins this.

**Draft, then roll out by hand.** `submit.production.android` in `eas.json` sets
`releaseStatus: "draft"`, so an `eas submit` to the production track creates a **draft
release** rather than eas-json's default `completed` (100% the moment Play approves).
Nothing goes live until someone opens Play Console → Releases → Production, reviews the
draft and starts the rollout. Start **staged** (10–20%) and increase once Sentry and the Play
vitals for the new versionCode are clean; halt there if they are not. Play does not offer a
staged rollout for an app's **first** release on a track — that one is a full rollout by
construction, which is the other reason the profile does not hard-code a percentage.

**Read the state before you promote, not after.** `node scripts/play-status.mjs` prints every
track's releases, their statuses and versionCodes,
straight from the Play Developer API, using the same gitignored service account `eas submit`
uses. It is the cheapest way to answer "did that promotion actually land?" — Play reports a
promotion that was started and abandoned as a `draft`, which is a state `eas build:list`
cannot show you and this runbook's prose will not tell you once it goes stale. It is read-only
(each run creates a Play *edit* and abandons it) and prints no secret material.

It is deliberately **not** an npm script. `package.json`'s `scripts` field is one of the five
contents the runtime fingerprint hashes (`scripts/check-dependency-bump.mjs:18-27` records the
measurement, including that adding a single script moved the hash while a dependency bump left it
byte-identical). A script entry would therefore move the runtime version and make every shipped
binary ineligible for the production OTA — severing OTA to the very beta candidate this runbook
exists to promote, in exchange for a shorter command.

## 2. Cutting a candidate

1. Land every native-relevant change first (adaptive icon GOO-485, notification icon/channel
   GOO-486, `expo-keep-awake` GOO-482, any `app.json` plugin change). Native changes move the
   Android fingerprint; a JS-only change after the build still reaches it OTA.
2. `eas build --profile production --platform android` from the release commit (app-bundle;
   `autoIncrement` bumps versionCode remotely — `appVersionSource: remote`).
3. Record the build's **runtime version** (`eas build:view <id>` → runtime) next to the iOS
   one wherever fingerprints are tracked. When a dependency PR asks whether OTA still reaches
   shipped builds, measure **both** platforms —
   `npx @expo/fingerprint fingerprint:generate --platform android` as well as `ios` — and compare
   against the runtime of the build on each store; the header of
   `scripts/check-dependency-bump.mjs` explains what actually moves the hash.
4. Submit to the **internal** track, install from Play on a real device (not a sideload — Play
   Billing and license testing only work on Play installs), run the smoke list below, then
   promote through closed testing to production.

### Smoke list on the Play-installed build

- Record a 2-minute take with the screen left alone (keep-awake, GOO-482); a take with a
  permission dialog / share sheet opened mid-way survives, leaving the app still stops it.
- First word of a take that starts on the cue is in the transcript (GOO-483).
- Tab bar clear of the system navigation bar on 3-button and gesture nav, both themes (GOO-481).
- Paywall shows real prices; a license tester completes and restores a test purchase
  (GOO-484).
- A pipeline-complete push arrives with the brand glyph + colour under the "GoodParts"
  channel (GOO-486); the launcher and themed icon show the "g" mark (GOO-485).

## 3. Play Console forms

These are required before a production release and are answered once, then kept current.
Answers below are what the app actually does — check them against
`context/intent/feature-privacy-controls.md` before submitting.

**Data safety**

| Data | Collected | Shared | Purpose / note |
|---|---|---|---|
| Audio (microphone) | Yes — transient | Transcription provider only when the user chooses cloud transcription | On-device transcription keeps audio on the phone; cloud transcription uploads the WAV and it is deleted after transcription (feature-privacy-controls). Never used for training. |
| Journal text (transcripts, parts, insights) | Yes | No | App functionality; stored in Supabase (Postgres) keyed to the user's account. User-deletable in-app. |
| App activity / diagnostics (crash logs, performance) | Yes | Sentry (processor) | Diagnostics. Sensitive query params are sanitised; console breadcrumbs are dev-only (`src/services/sentry.ts`). |
| Purchase history | Yes | RevenueCat (processor), Google Play | Entitlement for GoodParts Pro. |
| Device / push identifiers | Yes | Firebase Cloud Messaging (processor), Expo push service | Pipeline-complete and reminder notifications. |
| Account identifiers | Anonymous Supabase auth by default; Google Sign-In optional | No | Anonymous users are real rows (session durability: GOO-490). |

- **Encrypted in transit:** yes (HTTPS everywhere). **User can request deletion:** yes — the
  in-app flow deletes the account and everything in it (feature-privacy-controls). Play also
  requires a **web URL** for deletion requests for any app that supports account creation:
  publish/confirm one alongside the privacy policy before the production submission.
- **Privacy policy URL:** `https://feelingmindful.com/apps/good-parts/privacy`.
- **Health apps declaration:** GoodParts is a journaling app, not a medical device and not a
  health-data (Health Connect) consumer; declare accordingly and keep store copy clear of
  clinical claims (the same constraint as App Store 1.4.1).
- **Content rating (IARC):** complete the questionnaire honestly — user-generated content is
  private to the author, no sharing surface, no gambling/violence; typically lands at
  Everyone/3+. **Target audience:** 18+ (adults); the app is not designed for children.
- **Ads:** none. **Government app:** no. **News app:** no.

## 4. In-app products ↔ RevenueCat

| Play Console product (package `com.feelingmindful.goodparts`) | Kind | RevenueCat Google app |
|---|---|---|
| `com.feelingmindful.goodparts.annual` | Subscription, base plan active | attached to the **Current** offering |
| `com.feelingmindful.goodparts.monthly` | Subscription, base plan active | attached to the **Current** offering |

`src/revenuecat/config.ts` (`PRODUCT_IDS`), entitlement `GoodParts Pro`. The Android API key
is `EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY` (`goog_…`) in the production EAS environment,
gated by `scripts/assert-production-env.mjs`. An empty catalog on Android
("offerings unavailable", Sentry GOODPARTS-IOS-19) has so far been environmental, not code —
GOO-484 is the verification with a real test purchase. **License testers** (Play Console →
Settings → License testing) must be opted in to the closed track and install from Play for
sandbox purchases to work.

## 5. Signing and credentials

- **Play App Signing.** Google Sign-In from a Play-installed build only works if the **App
  Signing key** certificate SHA-1/SHA-256 (Play Console → Test and release → App integrity →
  App signing) — not only the upload key EAS signs with — is registered as an Android OAuth
  client in the Google Cloud project behind `google-services.json` (`775330661162`) and in the
  Firebase project settings (`goodparts-prod`). **Verified 2026-08-19 (GOO-491)** — the App
  Signing certificate was read from a Play-signed vC12 artifact (`generatedApks` API →
  `keytool -printcert`). Both certificates below are registered by their **SHA-1** — as
  Android OAuth clients in Cloud project `775330661162` (google-services.json `oauth_client`
  type 1, keyed on the SHA-1) and on the Firebase Android app (which lists SHA-1s only) —
  which is why the vC12 crawler's id_token sign-ins succeeded. The SHA-256 column is the
  App Signing key's other fingerprint, recorded for cross-checking against
  `generatedApks.certificateSha256Hash`; it is not itself a registration:

  | Key | SHA-1 | SHA-256 | Registered in |
  |---|---|---|---|
  | App signing key (Google-held; signs everything Play serves) | `61:9F:DA:1C:C0:48:62:13:75:48:53:C2:DC:BB:0A:99:B9:6C:9D:A6` | `CE:A2:49:8C:02:89:69:5A:51:62:F6:D7:17:32:78:F2:EF:7D:5D:32:A1:49:CC:0E:61:8D:99:3B:7A:B3:45:C3` | Cloud Console OAuth (Android client), Firebase |
  | Second registered cert (upload/EAS keystore, by elimination — not what Play serves) | `C8:15:F9:E7:3E:61:E3:89:E9:67:C2:8D:7E:96:D5:7C:5B:A3:D5:6A` | — | Cloud Console OAuth (Android client), Firebase |

  Re-verify after any App Signing key rotation: `generatedApks.list` returns the current
  `certificateSha256Hash` per versionCode.

  `google-services.json` is committed and contract-tested (`expoConfigContract.test.ts`);
  re-download it after adding a fingerprint in Firebase.
- **FCM V1.** Expo push reaches Android only if the FCM V1 service-account credential is on
  the EAS project (`eas credentials` → Android → Push Notifications → FCM V1). No Android
  build before GOO-488 has ever exercised push (#303 added `google-services.json` after
  vC12), so verify the credential is present before the candidate build.
- **Play submit** authenticates with `./play-service-account.json` (gitignored) via
  `eas submit`; the same service account needs *Release manager* on the Play app.

## 6. Production access for a new developer account

**This account is exempt.** The Play developer account behind `com.feelingmindful.goodparts`
is an **organisation** account (confirmed 2026-09-16), and the requirement below applies only
to personal accounts. There is no 12-tester, 14-day gate on the way to production here.

Recorded because the ambiguity was expensive: this section previously said "if the account is
subject to that requirement, the closed-testing period is the gating item, not engineering",
and on that reading every Android plan had a fortnight baked into it that does not exist.

For reference, the rule that does not apply: personal developer accounts created after
13 November 2023 must run a **closed test with at least 12 opted-in testers for 14 continuous
days** before they can apply for production access (Google Play Console Help → "Requirements
for new personal developer accounts"; still current as of 2026-08). If the account type ever
changes, the tell is a Play Console → Dashboard card reading "Apply for production".

**Closed testing is therefore a quality step, not a gate.** It is still worth running for the
pre-launch report and for license testing, and §1's promotion path stays internal → closed →
production with the same AAB. But an Android release is not fourteen days away by
construction, and nothing here should be planned as if it were.

## 7. Ownership of status claims

- `context/intent/project-intent.md` states the platform status, and it must match what Play
  actually serves. Since 2026-09-13 that is "live on internal testing; a closed-testing release
  exists but has not been rolled out". Do not upgrade that to "in closed testing" until a
  closed-testing release is genuinely rolled out — a `draft` release reaches nobody. The same
  caution applies in the other direction: keep it clear of "in production" until the first
  production-track rollout reaches 100%.
- Re-read the status block at the top of this file against `node scripts/play-status.mjs`
  whenever you touch Play. Prose about release state decays faster than anything else in the
  repo; the API does not.
- The fingerprint rule in `AGENTS.md` follows the measured behaviour recorded in
  `scripts/check-dependency-bump.mjs`: of `package.json`, only the `scripts` field is hashed
  directly; dependency changes move the fingerprint only when they change the set of
  autolinked native modules.
