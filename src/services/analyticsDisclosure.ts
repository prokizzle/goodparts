/**
 * The product-analytics consent (GOO-969), as Nick signed it on 2026-10-08. Shown whole wherever
 * analytics is asked for: the onboarding step after permissions, the Privacy & data toggle, and the
 * one ask after a claimed anonymous journal. A grant attests this exact text: the ledger records
 * sha256(ANALYTICS_DISCLOSURE_TEXT) (ANALYTICS_DISCLOSURE_SHA256, kept in consentLedgerState.ts).
 *
 * Any change to this file needs a new ANALYTICS_CONSENT_VERSION, ANALYTICS_DISCLOSURE_SHA256, a row
 * in backend/supabase/manifests/consent-disclosures.json and a migration that seeds it and retires
 * the version it replaces; analyticsDisclosure.test.ts pins this whole source to the version.
 * Headings, button labels and the policy link are chrome, outside the hash.
 */
export const ANALYTICS_CONSENT_VERSION = '2026-10-08';
export const ANALYTICS_DISCLOSURE_TEXT =
  'Allow GoodParts to send usage analytics to PostHog, so we can see which parts of the app work? The app sends only a fixed list of events: app opened, onboarding completed, first session started and completed, paywall viewed, and purchase started, completed or restored. Each carries where in the app it happened and, for purchases, the plan (annual or monthly). Events are filed under a random analytics ID made for your account, not your account ID or email, with your phone\'s operating system and the app version. They never include journal content, recordings, transcripts, names, prices or session replays, and are never used for advertising or shared with ad networks. PostHog processes them in the US; our project discards IP addresses, and the app turns off location lookup. Saying no changes nothing else in the app. You can turn analytics off at any time in Settings, then Privacy & data; that stops sending, and deleting your account asks PostHog to delete what was sent. Recipient details: goodparts.ai/consumer-health-privacy.';
