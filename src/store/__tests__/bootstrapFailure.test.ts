/**
 * The bootstrap's failure report (GOO-1160): only its own deadline, reached with requests sent and
 * nothing back, is tagged and fingerprinted as unreachable, and only the second such in a row
 * changes home's copy.
 */
import { reportBootstrapFailure } from '../bootstrapFailure';
import { BOOTSTRAP_TIMEOUT_MESSAGE } from '../journalStoreHelpers';
import {
  NETWORK_REACHABILITY_TAG,
  REQUESTS_SENT_NO_RESPONSE,
  SUPABASE_UNREACHABLE_FINGERPRINT,
  createSupabaseReachability,
  type SupabaseReachability,
} from '../../services/supabaseReachability';

const BASE_TAGS = { module: 'journal', phase: 'bootstrap', operation: 'initialize', flow: 'initialize' };

function tracker(noResponse: boolean): SupabaseReachability {
  const real = createSupabaseReachability();
  return { ...real, requestsSentNoResponse: () => noResponse };
}

describe('reportBootstrapFailure', () => {
  it('tags a deadline with requests sent and nothing back, under the shared fingerprint', () => {
    const report = reportBootstrapFailure(new Error(BOOTSTRAP_TIMEOUT_MESSAGE), tracker(true));
    expect(report.captureContext).toEqual({
      tags: { ...BASE_TAGS, [NETWORK_REACHABILITY_TAG]: REQUESTS_SENT_NO_RESPONSE },
      fingerprint: [...SUPABASE_UNREACHABLE_FINGERPRINT],
    });
    // The first one keeps the plain retry copy: one stall can be a blip.
    expect(report.supabaseUnreachable).toBe(false);
  });

  it('changes the copy on the second no-response bootstrap in a row', () => {
    const reachability = tracker(true);
    reportBootstrapFailure(new Error(BOOTSTRAP_TIMEOUT_MESSAGE), reachability);
    expect(reportBootstrapFailure(new Error(BOOTSTRAP_TIMEOUT_MESSAGE), reachability).supabaseUnreachable).toBe(true);
  });

  it('reports a deadline on a network that is answering as before, and resets the streak', () => {
    const reachability = tracker(false);
    reachability.recordBootstrap('unreachable');
    const report = reportBootstrapFailure(new Error(BOOTSTRAP_TIMEOUT_MESSAGE), reachability);
    expect(report).toEqual({ captureContext: { tags: BASE_TAGS }, supabaseUnreachable: false });
    expect(reachability.lastBootstrapUnreachable()).toBe(false);
  });

  it('never reads another failure as unreachable, whatever is in flight', () => {
    const reachability = tracker(true);
    reachability.recordBootstrap('unreachable');
    expect(reportBootstrapFailure(new Error('boom'), reachability)).toEqual({
      captureContext: { tags: BASE_TAGS },
      supabaseUnreachable: false,
    });
    expect(reportBootstrapFailure(BOOTSTRAP_TIMEOUT_MESSAGE, reachability).supabaseUnreachable).toBe(false);
  });
});
