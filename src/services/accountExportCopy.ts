/**
 * What the Export screen says (GOO-892). The list follows what `export_account_data` returns
 * (backend migration 20261002000009); apps/goodparts-web's /your-data page says the same.
 */
import type { AccountExportFailure } from '../supabase/accountExportRpc';

export const ACCOUNT_EXPORT_INCLUDES: readonly string[] = [
  'Entries and transcripts',
  'Parts, people and how they connect',
  'Insights, prompts and summaries',
  'Part visits, suggestions and imports',
  'Privacy requests, consent choices and security notices',
  'Account and subscription status',
  // GoodParts data only: a GoodParts sign-in exports no other app's data (goodparts-lyu). The whole
  // account, Simple Rituals included, comes through a privacy request.
];

export const EXPORT_WRITE_FAILED = 'Export failed: could not create the export file.';

const FAILURE_COPY: Record<AccountExportFailure, string> = {
  unavailable: 'Export isn’t available yet. Try again later, or make a privacy request for a copy under Privacy & data.',
  session_changed: 'Your account changed while exporting. Nothing was saved. Try again.',
  no_session: 'Export needs your account on our servers, and this device isn’t connected to your account yet.',
  failed: 'Export failed: could not download your data. Check your connection and try again.',
};

export function accountExportFailureCopy(failure: AccountExportFailure): string {
  return FAILURE_COPY[failure];
}
