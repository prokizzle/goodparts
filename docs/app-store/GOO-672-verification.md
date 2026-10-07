# GOO-672 — App Store metadata correction

Verified and applied 2026-09-21 UTC for GoodParts (`6757692886`). Owner approved the exact
metadata and privacy-label corrections in the task and confirmed the existing sandbox review
credentials are verified and still valid. No credential values are recorded here.

## Version and build

- Version `1.0`, ID `9a374de1-a472-4643-9aad-c1954ddd773c`: **REJECTED**, manual release.
  This supersedes the September 19 “waiting for review” observation for this version.
- Attached build remains **96**, ASC ID `06531193-2a40-4fba-84ff-de218fafb72d`, VALID.
- EAS production build `b339b9a6-3223-40a3-9d88-c74803b44dcc`, created September 16, source
  `6af8c1e76635e67cfc96ea5a6211687381d9788a`, fingerprint
  `026428adf316bd30ca3b4816f4a0347640213f42`.
- That source hides the on-device engine choice (`ON_DEVICE_TRANSCRIPTION_SELECTABLE=false`),
  uses the production environment, and supports anonymous journal onboarding plus optional
  Apple/Google sign-in. Its auth flow persists the optional provider display name. Cloud
  behavior is corroborated by the existing GOO-654 launch evidence. No physical-build smoke
  test was performed in this task; the SDK retains an on-device fallback when cloud is disabled.

## Applied and read back

Canonical metadata is in [metadata](metadata/); exact reviewer instructions are in
[review-notes.txt](review-notes.txt). Changes:

- Replaced “Encrypted. Never shared. Yours.” with the reviewed service-provider processing,
  no-sale/no-training and optional ChatGPT authorization wording from GOO-654.
- Removed “or type” from the entry instruction: this is a voice-journaling app.
- Set privacy policy to `https://goodparts.ai/privacy` and privacy choices to
  `https://goodparts.ai/consumer-health-privacy`. Both returned HTTP 200; both name AssemblyAI
  and the privacy contact. The previous feelingmindful.com privacy URL redirects to the
  canonical policy.
- Replaced the ~488 MB download, on-device-only and live-transcription review instructions
  with cloud processing after Stop, AssemblyAI (EU), and Vercel AI Gateway. Clarified anonymous
  access and the role of the existing sandbox purchase credentials.
- Read back description and app-info fields matched the canonical files. Review notes matched
  after trimming Apple's trailing whitespace. Demo-account name, password field representation
  and required flag were unchanged; credential validity is owner-confirmed, not an automated login test.

`asc metadata validate --subscription-app` reported zero errors/warnings. A dry run showed
only the description and two privacy URL changes. The apply succeeded, and a fresh pull
verified them. Review detail ID: `f8172870-f1ff-43a8-871c-d791041b2cdd`.

## Published privacy declarations

The authenticated App Store Connect App Privacy page initially listed eight data types.
It now lists eleven, with no unfinished-setup warning and a fresh Published timestamp.

| Data type changed | Purpose | Linked to user | Tracking |
| --- | --- | --- | --- |
| Name (added) | App Functionality | Yes | No |
| Health (added) | App Functionality, Product Personalization | Yes | No |
| Audio Data (added) | App Functionality | Yes | No |
| Other User Content (purpose updated) | App Functionality, Product Personalization | Yes | No |

The other seven existing declarations were retained. Health covers the app's intentional
mental-health journaling/inferences; Name covers the persisted optional sign-in name; Audio
Data covers uploaded recordings. Journal/health content also customizes prompts and insights.
Apple's [data-type and purpose definitions](https://developer.apple.com/app-store/app-privacy-details/)
were checked, including its free-form-content guidance; the change does not classify every
incidental fact a user might mention as a separately collected data type.

## Coordination and release boundary

Both GoodParts Premium products still report **READY_TO_SUBMIT**:
`com.feelingmindful.goodparts.monthly` ($4.99 USD) and
`com.feelingmindful.goodparts.annual` ($34.99 USD). GOO-574 continues to own their review and
purchase-readiness work. No subscription, build attachment, review submission or release was
changed. The version remains REJECTED with build 96; metadata correction is not a resubmission
or launch approval. GOO-673's separate launch decision remains outstanding.

## 2026-10-07 read-back for GOO-919

Read the authenticated [App Privacy page](https://appstoreconnect.apple.com/apps/6757692886/distribution/privacy)
without changing or publishing declarations. The page reports “Published 5 days ago” and eleven
types. [privacy-label.json](privacy-label.json) records the manifest representation for the
[native declaration decision](../../context/decisions/036-ios-privacy-manifest.md).

| Data type | Purposes | Linked collection | Tracking |
| --- | --- | --- | --- |
| Name | App Functionality | Yes | No |
| Email Address | App Functionality | Yes | No |
| Health | App Functionality, Product Personalization | Yes | No |
| Audio Data | App Functionality | Yes | No |
| Other User Content | App Functionality, Product Personalization | Yes, see below | No |
| User ID | App Functionality, Analytics | Yes | No |
| Device ID | App Functionality, Analytics | Yes | No |
| Purchase History | App Functionality, Analytics (added 2026-10-07, GOO-778: PostHog purchase_* events carry product_id and period) | Yes | No |
| Product Interaction | App Functionality, Analytics | Yes | No |
| Crash Data | App Functionality, Analytics | Yes | No |
| Performance Data | App Functionality, Analytics | Yes | No |

The published preview includes Other User Content under **both** Data Linked to You and Data
Not Linked to You. Its summary says linked; opening its edit wizard shows unlinked selected,
with the two purposes above and no tracking. Cancelled the wizard without publishing. The
manifest uses `Linked: true` because the published preview declares linked collection and the
app stores account-owned journals. The snapshot represents that aggregate declaration, not a
raw export of Apple's inconsistent UI. Remote-label reconciliation remains a separate task.

### Native delivery evidence

Measured with Node 22.22.3, a clean `npm ci`, no tracked native directories and the installed
`@expo/fingerprint` CLI, against parent `36a86c41` and this config change:

| Platform | Before | After |
| --- | --- | --- |
| iOS | `3e030b837d094e8fe50635577bc497de781f4d3a` | `2be91f44779f9a11c6e4f2f35f5c18b092e5d835` |
| Android | `1e568af4520c7c1cc4edf464dec884a312adb805` | `7996fd529fc2f0f7fe9d185907715b8813349f95` |

Only the `expoConfig` fingerprint source changed on each platform. The iOS config is included
in Android's config hash too; both platforms need replacement binaries to receive this runtime.
No runtime override or fingerprint exclusion was added.

Local `expo prebuild --platform ios --no-install --skip-dependency-update react,react-native`
completed. `plutil` conversion and a Node assertion verified the generated app-level manifest
contains all eleven expected dictionaries, the three API reasons, and `NSPrivacyTracking: false`.
The Xcode project includes `PrivacyInfo.xcprivacy` in its Resources build phase. No package or
lockfile changed. This verifies generation, not the final signed IPA.

**Verified on the store build (2026-10-07):** EAS build 541fd50d (1.0.0, build 102, commit 9b6c282c,
runtime 410079a8…). Its IPA's app-level `Payload/*.app/PrivacyInfo.xcprivacy` passed the assertion
below unchanged: `NSPrivacyTracking` false; `NSPrivacyCollectedDataTypes` deep-equal to
`app.json` (11 types, all linked and not tracking, Purchase History with App Functionality and
Analytics per GOO-778); all 3 required-reason API types present with their reasons. A separate
comparison against `privacy-label.json` matched too.

The check used for build 102, reusable for later store builds (inspect the app-level manifest, not an SDK resource bundle's):

```bash
unzip -p goodparts.ipa 'Payload/*.app/PrivacyInfo.xcprivacy' > /tmp/goodparts-privacy.plist
plutil -convert json -o /tmp/goodparts-privacy.json /tmp/goodparts-privacy.plist
node - <<'JS'
const assert = require('node:assert/strict');
const manifest = require('/tmp/goodparts-privacy.json');
const expected = require('./apps/goodparts/app.json').expo.ios.privacyManifests;
assert.equal(manifest.NSPrivacyTracking, false);
assert.deepEqual(manifest.NSPrivacyCollectedDataTypes, expected.NSPrivacyCollectedDataTypes);
for (const api of expected.NSPrivacyAccessedAPITypes) {
  const actual = manifest.NSPrivacyAccessedAPITypes.find(
    item => item.NSPrivacyAccessedAPIType === api.NSPrivacyAccessedAPIType,
  );
  for (const reason of api.NSPrivacyAccessedAPITypeReasons) {
    assert.ok(actual?.NSPrivacyAccessedAPITypeReasons.includes(reason));
  }
}
JS
```

Run the comparison from this release's repository checkout. Record the EAS build ID, source
SHA and packaged manifest result here before closing GOO-919. No binary was built or submitted
as part of the config fix.
