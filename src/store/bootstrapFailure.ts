/**
 * How the journal store reports a failed bootstrap (GOO-1160). journalStore.ts is outside the
 * coverage gate, so the decision lives here and the store only applies it.
 */
import {
  NETWORK_REACHABILITY_TAG,
  REQUESTS_SENT_NO_RESPONSE,
  SUPABASE_UNREACHABLE_FINGERPRINT,
  UNREACHABLE_COPY_STREAK,
  type SupabaseReachability,
} from '../services/supabaseReachability';
import { BOOTSTRAP_TIMEOUT_MESSAGE } from './journalStoreHelpers';

export interface BootstrapFailureReport {
  /** The Sentry capture context: the bootstrap's tags, and the shared fingerprint when unreachable. */
  captureContext: {
    tags: Record<string, string>;
    fingerprint?: string[];
  };
  /** Whether home should say the network is the problem rather than offer a plain retry. */
  supabaseUnreachable: boolean;
}

const BOOTSTRAP_TAGS = { module: 'journal', phase: 'bootstrap', operation: 'initialize', flow: 'initialize' };

/**
 * Classifies a failed bootstrap and records it in the streak. Only the bootstrap's own deadline,
 * reached with requests sent and nothing back, counts as unreachable: any other failure is
 * something the server or the device said, and resets the streak.
 */
export function reportBootstrapFailure(error: unknown, reachability: SupabaseReachability): BootstrapFailureReport {
  const timedOut = error instanceof Error && error.message === BOOTSTRAP_TIMEOUT_MESSAGE;
  const unreachable = timedOut && reachability.requestsSentNoResponse();
  const streak = reachability.recordBootstrap(unreachable ? 'unreachable' : 'failed');
  if (!unreachable) return { captureContext: { tags: { ...BOOTSTRAP_TAGS } }, supabaseUnreachable: false };
  return {
    captureContext: {
      tags: { ...BOOTSTRAP_TAGS, [NETWORK_REACHABILITY_TAG]: REQUESTS_SENT_NO_RESPONSE },
      fingerprint: [...SUPABASE_UNREACHABLE_FINGERPRINT],
    },
    supabaseUnreachable: streak >= UNREACHABLE_COPY_STREAK,
  };
}
