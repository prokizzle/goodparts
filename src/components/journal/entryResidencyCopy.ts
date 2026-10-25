/**
 * Every word of an entry's "Where this entry lives" block (GOO-596), and nothing else.
 *
 * Approved by Nick, 2026-10-24, as drafted: "encrypted", the title, and "Analysis: no record of
 * it." The three AssemblyAI lines name its EU processing endpoint, as the consent text does, and
 * never call the provider EU-only (GOO-666 E10, privacyCopyClaims.test.ts): corrected wording
 * approved by Nick the same day. The older-take line's second sentence is dropped for a take
 * recorded after the app began reporting its route (ROUTE_REPORTED_SINCE), where it would not be
 * true (coordinator, 2026-10-24, no new wording).
 *
 * ONE module on purpose, like deleteEntryCopy: the help centre quotes these strings word for word
 * (goodparts-web help-articles.test.ts holds each quote to the app's source).
 *
 * What the words must and must not say:
 *   - never "deleted" unless the stored delete time and the live re-read both say so;
 *   - a fact only the phone reported says "(recorded by this phone)";
 *   - a fact that cannot be established reads as unknown or unchecked, never as gone.
 */
import { DELETE_ENTRY_COPY } from './deleteEntryCopy';

export const ENTRY_RESIDENCY_COPY = {
  title: 'Where this entry lives',

  transcriptEncrypted: 'Transcript: stored in your account, encrypted.',
  transcriptStored: 'Transcript: stored in your account.',
  transcriptUnchecked: 'Transcript: couldn’t be checked just now.',

  recordingOnPhone: 'Recording: transcribed on this phone and never uploaded (recorded by this phone).',
  recordingDirect:
    'Recording: sent from this phone through Supabase to AssemblyAI’s EU processing endpoint to transcribe, and not kept by Good Parts (recorded by this phone).',
  recordingWaiting: 'Recording: uploaded to our private audio store, waiting to be transcribed.',
  recordingDeleted: (handedOff: string, deleted: string) =>
    `Recording: uploaded to our private audio store, handed to AssemblyAI’s EU processing endpoint on ${handedOff}, and deleted from our store on ${deleted}.`,
  recordingGoneUntimed: (handedOff: string) =>
    `Recording: uploaded to our private audio store and handed to AssemblyAI’s EU processing endpoint on ${handedOff}. Checked just now: it’s no longer in our store.`,
  recordingStillStored: 'Recording: still in our private audio store. It’s deleted once it has been transcribed.',
  recordingOlder: 'Recording: unknown. This entry is older than these records.',
  recordingUnknown: 'Recording: unknown.',
  noRecording: 'No recording.',
  recordingUnchecked: 'Recording: couldn’t be checked just now.',
  localCopy: 'A copy of the recording is still on this phone.',
  /** The delete flow's provider sentence, reused verbatim so the help quote stays one. */
  providerDisclosure: DELETE_ENTRY_COPY.providerDisclosure,

  analysisBy: (provider: string, region: string) => `Analysis: by ${provider} (${region}).`,
  analysisRegionUnknown: (provider: string) => `Analysis: by ${provider}, region unknown.`,
  analysisNone: 'Analysis: no record of it.',
  analysisUnchecked: 'Analysis: couldn’t be checked just now.',

  footer: (checked: string) => `Checked ${checked}. Database backups clear within 7 days.`,
} as const;

/** `llm_calls.provider` → the name shown. Anything unmapped is "an earlier provider". */
export const ANALYSIS_PROVIDER_NAMES: Readonly<Record<string, string>> = { bedrock: 'Amazon Bedrock' };
export const UNNAMED_ANALYSIS_PROVIDER = 'an earlier provider';

/** `llm_calls.region` → the name shown. Anything unmapped reads as region unknown. */
export const ANALYSIS_REGION_NAMES: Readonly<Record<string, string>> = { 'us-east-1': 'US East' };
