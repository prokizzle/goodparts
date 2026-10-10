/** Reads whether a take can be parked by a withdrawal (entryDeleteParked.ts, GOO-1040). */
import * as Sentry from '@sentry/react-native';
import { activeProcessingWithdrawal } from './processingWithdrawalState';

/**
 * Whether a collection withdrawal stands for the account. An answer that cannot be read is
 * reported and read as none, so the action stays hidden as for any entry still processing.
 * Loaded lazily: the journal module is the Supabase client, which the screen does not load.
 */
export async function collectionWithdrawnFor(uid: string | null): Promise<boolean> {
  if (uid === null) return false;
  try {
    const { activeProcessingWithdrawals } = require('../supabase/journal') as typeof import('../supabase/journal');
    return activeProcessingWithdrawal(await activeProcessingWithdrawals(uid), 'collection') !== null;
  } catch (error) {
    Sentry.captureException(error, { tags: { flow: 'entryDeleteParkedCheck' } });
    return false;
  }
}
