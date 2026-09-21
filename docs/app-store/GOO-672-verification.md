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
