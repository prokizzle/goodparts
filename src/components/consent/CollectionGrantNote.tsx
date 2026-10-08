import type { StyleProp, ViewStyle } from 'react-native';
import type { CollectionGrantStatus } from '../../services/collectionGrant';
import { useCollectionGrant, type CollectionGrantGate } from '../../hooks/useCollectionGrant';
import { CollectionConsentNote } from './CollectionConsentNote';

export interface CollectionGrantNoteProps {
  /** The answer to show, usually from useCollectionGrantStatus or a refused send. */
  status: CollectionGrantStatus;
  /** Called once the grant is stored from this note, or a re-check finds one in force. */
  onGranted?: () => void;
  /** What the note says when the grant is missing; defaults to the typed-text line. */
  missingMessage?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The inline collection note under the contract v2 name (GOO-918), for a surface that holds the
 * status itself (journal import, for one). Renders nothing for 'granted'; for 'missing' a short note
 * and the collection switch, which records the grant for the signed-in account and then calls
 * `onGranted`; for 'unknown' a couldn't-check note with a retry. Shares CollectionConsentNote's
 * rendering and useCollectionGrant's grant writer and channel.
 */
export function CollectionGrantNote({ status, onGranted, missingMessage, style }: CollectionGrantNoteProps) {
  const own = useCollectionGrant();
  const gate: CollectionGrantGate = {
    ...own,
    status,
    check: async () => {
      const fresh = await own.check();
      if (fresh === 'granted') onGranted?.();
      return fresh;
    },
    grant: async () => {
      const stored = await own.grant();
      if (stored) onGranted?.();
      return stored;
    },
  };
  return <CollectionConsentNote gate={gate} missingMessage={missingMessage} style={style} />;
}
