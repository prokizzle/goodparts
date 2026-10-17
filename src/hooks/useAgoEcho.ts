import { useCallback, useEffect, useRef, useState } from 'react';
import * as Sentry from '@sentry/react-native';
import { agoQueryRanges, pickAgoEcho, type AgoCandidate, type AgoEcho } from '../components/journal/ago/agoEcho';
import { getAgoDismissal, saveAgoDismissal, type AgoDismissal } from '../services/agoDismissal';
import { loadEntriesWrittenIn, type WrittenRange } from '../supabase/journal';

export interface AgoEchoInput {
  /** accountDataKey(uid, accountDataGeneration); null signed out, when nothing is read. */
  accountKey: string | null;
  /** The app's local day (useHomePromptOptions), so the echo turns at midnight with the cards. */
  localDay: number;
  /**
   * The store's loadsApplied. It moves after every applied journal load, which follows an entry
   * delete and a part rename, merge or delete: the echo is read again, so a deleted entry or a
   * renamed part does not stay on the card until midnight.
   */
  revision: number;
  load?: (ranges: readonly WrittenRange[]) => Promise<readonly AgoCandidate[]>;
  now?: () => Date;
}

export interface AgoEchoState {
  echo: AgoEcho | null;
  /** × or a tap on the card: gone for the rest of the day, and the next match does not replace it. */
  dismiss: () => void;
}

const systemNow = () => new Date();

const dismissedToday = (stored: AgoDismissal | null, localDay: number, echo: AgoEcho) =>
  stored !== null && stored.day === localDay && stored.entryId === echo.entryId;

/**
 * Home's Ago card (GOO-766): at most one past entry echoed on its anniversary per account per day.
 * Candidates are read apart from the feed, for each account and day and again at each journal
 * load. A failed read is reported and the card keeps what it had; a late read for a previous
 * account, day or load is dropped. A dismissed or opened card is saved with the day on the device,
 * so a relaunch the same day does not bring it back.
 */
export function useAgoEcho({
  accountKey,
  localDay,
  revision,
  load = loadEntriesWrittenIn,
  now = systemNow,
}: AgoEchoInput): AgoEchoState {
  const key = accountKey === null ? null : `${accountKey}|${localDay}`;
  const [loaded, setLoaded] = useState<{ key: string; echo: AgoEcho | null; stored: AgoDismissal | null } | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  // Read when the read starts, not followed: the read turns on the account, the day and the load.
  const latest = useRef({ load, now });
  latest.current = { load, now };

  useEffect(() => {
    if (key === null) return undefined;
    let live = true;
    const at = latest.current.now();
    Promise.all([latest.current.load(agoQueryRanges(at)), getAgoDismissal()])
      .then(([entries, stored]) => {
        if (live) setLoaded({ key, echo: pickAgoEcho(entries, at), stored });
      })
      .catch((err: unknown) => {
        Sentry.captureException(err, { tags: { flow: 'agoEcho' } });
      });
    return () => {
      live = false;
    };
  }, [key, revision]);

  const current = key !== null && loaded?.key === key && dismissedKey !== key ? loaded : null;
  const echo = current?.echo && !dismissedToday(current.stored, localDay, current.echo) ? current.echo : null;
  const echoId = echo?.entryId ?? null;
  const dismiss = useCallback(() => {
    setDismissedKey(key);
    if (echoId !== null) void saveAgoDismissal({ day: localDay, entryId: echoId });
  }, [key, localDay, echoId]);
  return { echo, dismiss };
}
