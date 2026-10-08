/**
 * The cloud collection consent, layered (GOO-1003): storing and analysing the journal in the cloud,
 * transcription included (title since 2026-10-08.2, GOO-918). The first screen shows TITLE and
 * SUMMARY, rendered only by CloudDisclosureNotice; "See details" opens FULL. A grant attests the whole
 * screen: the ledger records sha256(CLOUD_DISCLOSURE_TEXT), the three joined by blank lines.
 *
 * Any change to TITLE, SUMMARY or FULL changes CLOUD_DISCLOSURE_TEXT and needs a new
 * CLOUD_CONSENT_VERSION, CLOUD_DISCLOSURE_SHA256, a row in
 * backend/supabase/manifests/consent-disclosures.json and a migration that seeds it and retires
 * the version it replaces; consentLedgerState.test.ts and cloudConsentAccountContract.test.ts fail
 * until they agree. The link label and the full-text sheet title are chrome, outside the hash.
 */
export const HEALTH_PRIVACY_URL = 'https://goodparts.ai/consumer-health-privacy';
export const PRIVACY_REQUEST_URL = 'mailto:privacy@feelingmindful.com?subject=GoodParts%20privacy%20request';
export const CLOUD_DISCLOSURE_TITLE = 'Store and analyse your journal in the cloud?';
export const CLOUD_DISCLOSURE_SUMMARY = 'GoodParts sends your recordings, journal text and the mental-health insights it derives to our cloud service providers to transcribe, store and analyse your journal. You can withdraw in Settings › Privacy & data.';
export const CLOUD_DISCLOSURE_FULL = 'Allow GoodParts to collect your recording and journal text to transcribe, store and analyse your journal? Audio goes through Supabase to AssemblyAI’s EU processing endpoint; our AssemblyAI account is opted out of its model-training program. Text and derived emotional, relationship and mental-health information are stored by Supabase, processed by our worker and analysed by AI models on Amazon Bedrock, both on Amazon Web Services (AWS) in the US East (N. Virginia) region, us-east-1. Our AWS account sets Amazon Bedrock’s data retention mode to none, under which Bedrock refuses any model that would need to store prompts or outputs, and model invocation logging is off, so our AWS account keeps no copy of them. We never use your journal to train AI. ChatGPT sharing requires a separate connection. You can request withdrawal, access or deletion from Settings, then Privacy & data. Withdrawal stops the affected features; it does not itself delete existing entries. Recipient details: goodparts.ai/consumer-health-privacy.';
export const CLOUD_DISCLOSURE_TEXT = [CLOUD_DISCLOSURE_TITLE, CLOUD_DISCLOSURE_SUMMARY, CLOUD_DISCLOSURE_FULL].join('\n\n');
export const CLOUD_DISCLOSURE_LINK_LABEL = 'See details';
export const CLOUD_DISCLOSURE_FULL_TITLE = 'How cloud storage and analysis work';
