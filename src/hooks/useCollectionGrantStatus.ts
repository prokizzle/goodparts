import { useCallback } from 'react';
import type { CollectionGrantStatus } from '../services/collectionGrant';
import { useCollectionGrant } from './useCollectionGrant';

export interface CollectionGrantStatusView {
  /** null until the first answer for the signed-in account. */
  readonly status: CollectionGrantStatus | null;
  /** Asks again now. */
  readonly refresh: () => Promise<void>;
}

/**
 * The signed-in account's collection grant under the contract v2 name (GOO-918). A view over
 * useCollectionGrant: it reads the uid from the journal store and re-reads when a grant lands or a
 * backstop refuses a send.
 */
export function useCollectionGrantStatus(): CollectionGrantStatusView {
  const { status, check } = useCollectionGrant();
  const refresh = useCallback(async () => {
    await check();
  }, [check]);
  return { status: status === 'checking' ? null : status, refresh };
}
