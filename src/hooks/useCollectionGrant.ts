import { useCallback, useEffect, useRef, useState } from 'react';
import { useJournalStore } from '../store/journalStore';
import {
  collectionGrantStatus,
  onCollectionGrantRefused,
  type CollectionGrantStatus,
} from '../services/collectionGrant';
import { grantCollectionConsent } from '../services/collectionConsentActions';
import { onTranscriptionPreferenceLanded } from '../services/transcriptionPreference';
import type { ConsentChannel } from '../services/transcriptionPreferenceState';

/**
 * The ledger channel of a grant given from an inline note beside a gated action (GOO-918).
 *
 * `app_queued_prompt` is the existing channel for a grant given on a prompt beside work held on the
 * device waiting for it, which is exactly what every inline note is: a parked take, or typed text
 * that was not sent. `app_record_prompt` meant a grant asked for at the moment a take started,
 * before any work existed, and nothing asks at that moment any more. No new channel is needed.
 */
export const INLINE_CONSENT_CHANNEL: ConsentChannel = 'app_queued_prompt';

/** The collection grant as a screen sees it: `checking` until the first answer for this account. */
export type CollectionGrantView = CollectionGrantStatus | 'checking';

export interface CollectionGrantGate {
  readonly status: CollectionGrantView;
  /** Asks again now; resolves with the fresh answer, which the gate also shows. */
  readonly check: () => Promise<CollectionGrantStatus>;
  /** Turns collection on from an inline note; resolves true once the grant is stored. */
  readonly grant: () => Promise<boolean>;
  /** True while a grant from this gate is being written. */
  readonly granting: boolean;
  /** True when the last grant from this gate failed to write. */
  readonly grantFailed: boolean;
}

/**
 * The signed-in account's collection grant, kept current for an inline note (GOO-918). Asks
 * `collectionGrantStatus` on mount and on an account change, and again whenever a grant write lands
 * or a backstop refuses a send, so the note appears and goes on its own.
 */
export function useCollectionGrant(): CollectionGrantGate {
  const uid = useJournalStore((s) => s.uid);
  const [answer, setAnswer] = useState<{ uid: string | null; status: CollectionGrantStatus } | null>(null);
  const [granting, setGranting] = useState(false);
  const [grantFailed, setGrantFailed] = useState(false);
  const mounted = useRef(true);
  const latest = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const check = useCallback(async () => {
    latest.current += 1;
    const seq = latest.current;
    const status = await collectionGrantStatus(uid);
    // Only the newest check speaks: an older answer could land after a grant and undo it.
    if (mounted.current && seq === latest.current) setAnswer({ uid, status });
    return status;
  }, [uid]);

  useEffect(() => {
    void check();
    const stopLanded = onTranscriptionPreferenceLanded(() => void check());
    const stopRefused = onCollectionGrantRefused(() => void check());
    return () => {
      stopLanded();
      stopRefused();
    };
  }, [check]);

  const grant = useCallback(async () => {
    setGranting(true);
    setGrantFailed(false);
    const stored = await grantCollectionConsent(uid, INLINE_CONSENT_CHANNEL);
    if (mounted.current) {
      setGranting(false);
      setGrantFailed(!stored);
    }
    if (stored) await check();
    return stored;
  }, [uid, check]);

  // An answer for another account is never shown as this one's.
  const status: CollectionGrantView = answer && answer.uid === uid ? answer.status : 'checking';
  return { status, check, grant, granting, grantFailed };
}
