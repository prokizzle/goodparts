/**
 * Copy for the consent toggle rows (GOO-918): the row labels and the link that opens a
 * disclosure's complete signed text are chrome, outside any ledger hash. The summaries are verbatim
 * excerpts of the signed texts in services/cloudDisclosure.ts and services/analyticsDisclosure.ts.
 */
import { CLOUD_DISCLOSURE_SUMMARY } from '../../services/cloudDisclosure';

export type ConsentKind = 'collection' | 'analytics';

export const CONSENT_ROW_LABEL: Readonly<Record<ConsentKind, string>> = {
  collection: 'Store and analyse your journal in the cloud',
  analytics: 'Usage analytics (no content)',
};

/**
 * The one line under each row's label (Nick, 2026-10-08): verbatim excerpts of the signed texts,
 * never new copy. Collection shows the signed summary; analytics shows the sentence that states its
 * no-content limit. ConsentToggleRow.test.tsx holds each to its signed text.
 */
export const CONSENT_ROW_SUMMARY: Readonly<Record<ConsentKind, string>> = {
  collection: CLOUD_DISCLOSURE_SUMMARY,
  analytics:
    'They never include journal content, recordings, transcripts, names, prices or session replays, and are never used for advertising or shared with ad networks.',
};

export const CONSENT_LEARN_MORE_LABEL = 'Learn more';
