import { useCallback, useEffect, useRef, useState } from 'react';
import { useKeyedLoad } from '../../hooks/useKeyedLoad';
import { getSystemEdges, getSystemEdgesForPart, dismissPartRelationship } from '../../supabase/systemEdges';

/** Mounted with an account/part key by SystemRelationships, so local corrections cannot cross accounts. */
export function useSystemEdges(partId?: string) {
  const load = useCallback(() => partId ? getSystemEdgesForPart(partId) : getSystemEdges(), [partId]);
  const { view, retry: reload } = useKeyedLoad(partId ?? 'system', load);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const retry = useCallback(() => { setFailed(false); reload(); }, [reload]);
  const seenFocus = useRef(false);
  const onFocus = useCallback(() => {
    if (seenFocus.current) retry();
    seenFocus.current = true;
  }, [retry]);
  const active = useRef(true);
  const pending = useRef(new Set<string>());
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const dismiss = useCallback(async (id: string) => {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setFailed(false);
    setDismissed(ids => [...ids, id]);
    try {
      await dismissPartRelationship(id);
    } catch {
      pending.current.delete(id);
      if (active.current) {
        setDismissed(ids => ids.filter(value => value !== id));
        setFailed(true);
      }
    }
  }, []);
  return { view, retry, onFocus, dismissed, dismiss, failed };
}
