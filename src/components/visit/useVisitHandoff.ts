import { useCallback, useState } from 'react';
import { useKeyedLoad } from '../../hooks/useKeyedLoad';
import { USE_SUPABASE } from '../../supabase/config';
import { getPartDepthConsent } from '../../supabase/journal';
import { getSystemEdgesForPart } from '../../supabase/systemEdges';
import { protectedPartOffer, type VisitRoute } from '../system/systemHandoffs';
import { consentReadFrom } from './visitPrompt';
import { visitHandoffFrom, visitHandoffNeeded, type ProtectorFirstHandoff } from './visitHandoff';

/**
 * What a Visit opened from a system edge adds (GOO-979): the opener above the prompt, and once the
 * Visit is saved, the offer to visit the guarded part. The edge is re-read by id. The first
 * handoff seen is held, so a later read cannot take the opener away under an answer.
 *
 * The guarded part's go-deeper consent is read only after the save, so the offer reflects the
 * consent as it stands then, and only a settled 'granted' offers it (protectedPartOffer).
 */
export function useVisitHandoff(partId: string, edgeId: string | undefined, saved: boolean): {
  opener: string | null;
  offer: { label: string; route: VisitRoute } | null;
} {
  const needed = USE_SUPABASE && visitHandoffNeeded(edgeId);
  const loadEdges = useCallback(() => getSystemEdgesForPart(partId), [partId]);
  const edges = useKeyedLoad(needed ? `${partId}#${edgeId}` : undefined, loadEdges, needed);
  const live = visitHandoffFrom(edges.view, partId, edgeId);
  const [held, setHeld] = useState<ProtectorFirstHandoff | null>(null);
  if (held === null && live !== null) setHeld(live);
  const handoff = held ?? live;

  const reading = saved && handoff !== null;
  const consent = useKeyedLoad(handoff?.guarded.id, getPartDepthConsent, USE_SUPABASE && reading);
  return {
    opener: handoff?.opener ?? null,
    offer: protectedPartOffer(handoff, consentReadFrom(reading, consent.view)),
  };
}
