import * as Sentry from '@sentry/react-native';
import { saveCloudConsent } from './transcriptionPreference';
import { activeProcessingWithdrawal } from './processingWithdrawalState';
import type { ConsentChannel } from './transcriptionPreferenceState';

export interface GrantCollectionOptions {
  /**
   * Whether a 'collection' withdrawal is in force, when the caller has just read it (Privacy & data
   * has). Left out, it is read here. Ignored in Firebase mode, which has no withdrawal authority.
   */
  readonly withdrawn?: boolean;
}

/**
 * Turns collection on for `uid` from a toggle (GOO-918): Privacy & data, or an inline note beside a
 * gated action. Unlike the onboarding grant it leaves the transcription engine choice alone.
 *
 * A 'collection' withdrawal in force is reinstated first: the withdrawal revoked the ledger's grant
 * and a device grant under it would gate nothing open. The device grant is then written for the
 * current disclosure on `channel`; its landing prompts the consent outbox to send it to the ledger.
 *
 * Resolves true once the device grant is stored, false when anything failed (never rejects). A
 * failed read or reinstatement grants nothing, so the toggle stays off rather than claiming a grant
 * the server would refuse.
 */
export async function grantCollectionConsent(
  uid: string | null,
  channel: ConsentChannel,
  options: GrantCollectionOptions = {},
): Promise<boolean> {
  if (uid && process.env.EXPO_PUBLIC_USE_SUPABASE === 'true') {
    try {
      const journal = require('../supabase/journal') as typeof import('../supabase/journal');
      const withdrawn =
        options.withdrawn ??
        activeProcessingWithdrawal(await journal.activeProcessingWithdrawals(uid), 'collection') !== null;
      if (withdrawn) await journal.reinstateAccountProcessing('collection', uid);
    } catch (error) {
      Sentry.captureException(error, { tags: { flow: 'grantCollectionConsent' } });
      return false;
    }
  }
  return saveCloudConsent(uid, Date.now(), channel);
}
