# GoodParts release checklist

The Split release lane owns this checklist. The Aesthetic owns screenshot QA.
The binary checks below do not replace the store-asset gate: Apple reviews the
screenshots as part of the product.

## Pre-submission screenshot-provenance gate

Record the evidence on the release issue before any App Store Connect
submission. A missing field is a **FAIL**, not an assumed pass.

- [ ] **Owner:** The Split release lane (ops) records the result; The Aesthetic
      signs off the visual review.
- [ ] **Device class:** GoodParts declares **iPhone only** (`ios.supportsTablet`
      is `false`); the approved set contains genuine captures for each iPhone
      bucket configured in ASC. iPad is out of scope for this product.
- [ ] **Provenance:** every image is a direct capture from the GoodParts app on
      a real device or iOS simulator. Marketing composites, pasted device
      frames, and non-iOS status bars are not acceptable.
- [ ] **Content:** the ordered set leads with voice journaling, private/cloud
      transcription as currently shipped, parts detection, relationship or
      pattern insights, and reflection prompts. No stale or unsupported claim
      appears in-frame.
- [ ] **Storage:** the approved originals and the review record are attached
      to the release issue; the canonical repo pointer is
      `apps/goodparts/docs/app-store/` and the ASC version/locale/device-set
      IDs are recorded below.
- [ ] **Evidence:** the release issue contains the asset inventory, reviewer,
      timestamp, pass/fail result, and links to both the approved originals and
      the ASC media record.

Do not submit or resubmit if any box is unchecked. A release issue must retain
the completed record so a later screenshot replacement can be diffed against
the approved set.

## Evidence record

Copy this table into the release issue and fill it before submission:

| Field | Required value |
| --- | --- |
| App/version/build | GoodParts / `1.0` / build number |
| ASC version localization | version, locale, and localization ID |
| Approved asset location | issue attachment or controlled release artifact URL |
| Device buckets | Every declared iPhone size present in ASC; no iPad bucket required |
| Capture provenance | device/simulator model, iOS version, capture date |
| Visual reviewer | The Aesthetic + date |
| Operational owner | The Split release lane (ops) + date |
| Result | `PASS` or `FAIL`, with failures listed |
| ASC record | link or immutable identifier for the saved media |

## Non-vacuous verification for the current release

The gate must be run against both comparison sets, not only an empty template:

1. **GOO-688 corrected set:** run the completed gate over the replacement
   screenshots, record `PASS`, and attach the inventory and ASC read-back.
2. **Rejected build-96 set:** run the same gate and record `FAIL`, including
   the non-iOS status-bar finding and any unsupported or stale in-frame claim.

The read-only ASC inspection recorded on 2026-09-21 for version `1.0`, locale
`en-US`, localization `7c6ae356-19fc-41de-a85e-54f861639f57` found complete
iPhone 6.7-inch and 6.5-inch sets. The absence of an iPad set is expected and
must not fail this gate. The corrected-set PASS still needs its visual review
and release-issue evidence; the rejected-set FAIL must preserve Apple's
non-iOS status-bar finding.

## Release stop rule

No App Store Connect submission for this release or the next one is allowed
after this checklist lands without the completed evidence record on the release
issue. If the asset set changes, rerun the gate and replace the record.
