import { useCallback, useEffect, useState } from 'react';
import { markTrialNoticeShown, readTrialNoticeShown, type TrialNoticeKind } from '../services/trialNotices';

export interface TrialNotice {
  readonly visible: boolean;
  readonly dismiss: () => void;
}

/**
 * One trial notice for the signed-in account (GOO-1151), at most once.
 *
 * `isDue` gets the account's shown flag (null until read) and says whether the notice is due:
 * `oneLeftNoticeDue` or `closeOfTrialDue` from services/trialNotices.ts. The moment the notice
 * first shows it is marked shown for the account, so it never comes back, even if the user leaves
 * without dismissing it. It stays up for that showing until dismissed, the account changes, or
 * the moment passes (the user subscribes, the paywall switch goes off, the count moves on); then
 * it hides and, being marked, does not come back.
 */
export function useTrialNotice(
  kind: TrialNoticeKind,
  uid: string | null,
  isDue: (shown: boolean | null) => boolean,
): TrialNotice {
  const [flag, setFlag] = useState<{ uid: string; shown: boolean } | null>(null);
  const [showingFor, setShowingFor] = useState<string | null>(null);
  const shown = flag !== null && flag.uid === uid ? flag.shown : null;
  const due = uid !== null && isDue(shown);
  // Whether the moment still holds, the flag aside: once shown the flag reads true, so `due` is false.
  const momentHolds = uid !== null && isDue(false);
  const showing = showingFor !== null && showingFor === uid && momentHolds;

  useEffect(() => {
    // A new account, sign-out included, ends the showing: coming back to an account must not
    // revive a notice that has been marked shown for it.
    setShowingFor(null);
    if (uid === null) return;
    let live = true;
    void readTrialNoticeShown(kind, uid).then((read) => {
      if (live) setFlag({ uid, shown: read });
    });
    return () => {
      live = false;
    };
  }, [kind, uid]);

  useEffect(() => {
    if (!due || uid === null) return;
    setShowingFor(uid);
    setFlag({ uid, shown: true });
    void markTrialNoticeShown(kind, uid);
  }, [due, kind, uid]);

  useEffect(() => {
    if (showingFor !== null && !momentHolds) setShowingFor(null);
  }, [showingFor, momentHolds]);

  const dismiss = useCallback(() => setShowingFor(null), []);
  return { visible: showing, dismiss };
}
