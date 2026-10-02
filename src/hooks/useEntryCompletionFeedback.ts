import { useEffect, useRef, type Dispatch } from 'react';
import { AccessibilityInfo } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { CompletionCard, EntryCompletionEvent } from '../components/journal/entryCompletion/entryCompletionState';
import {
  phase1Announcement,
  phase2Announcement,
  phase1LateKeys,
  type Phase2Items,
} from '../components/journal/entryCompletion/entryChangeSummary';
import { phase2ToSpeak, shouldGivePhase1 } from '../components/journal/entryCompletion/entryCompletionView';

/** Late items arriving close together are spoken as one update, this long after the last. */
export const PHASE2_ANNOUNCE_DEBOUNCE_MS = 3_000;

/**
 * The card's one haptic and its VoiceOver announcements (GOO-911, decision 033). Only on a focused
 * Home in an active app; counts only, never names. No live region and no focus move: late items
 * must not steal focus. The haptic follows the OS setting, as the app has no haptics toggle.
 * `homeActive` is false while a take is in flight, so nothing buzzes or speaks into a recording.
 */
export function useEntryCompletionFeedback(
  card: CompletionCard | null,
  items: Phase2Items | null,
  homeActive: boolean,
  dispatch: Dispatch<EntryCompletionEvent>,
): void {
  const toSpeak = card !== null && items !== null ? phase2ToSpeak(card, items, homeActive) : [];
  // Keyed by what would be said, counts included: another prompt in a category already pending
  // restarts the quiet period instead of being spoken mid-burst.
  const speakKey = items !== null && toSpeak.length > 0 ? phase2Announcement(items, toSpeak) : '';
  const latest = useRef({ items, toSpeak });
  latest.current = { items, toSpeak };

  useEffect(() => {
    if (card === null || !shouldGivePhase1(card, homeActive)) return;
    void Promise.resolve()
      .then(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
      .catch(() => undefined);
    // Late items already here are said now, once, rather than as an update 3 seconds on.
    const present = latest.current.items;
    AccessibilityInfo.announceForAccessibility(phase1Announcement(card.findings, present));
    dispatch({ type: 'phase1Given', entryId: card.entryId, keys: phase1LateKeys(present) });
  }, [card, homeActive, dispatch]);
  const entryId = card?.entryId ?? null;
  useEffect(() => {
    if (entryId === null || speakKey === '') return undefined;
    const timer = setTimeout(() => {
      const { items: now, toSpeak: keys } = latest.current;
      AccessibilityInfo.announceForAccessibility(phase2Announcement(now as Phase2Items, keys));
      dispatch({ type: 'phase2Spoken', entryId, keys });
    }, PHASE2_ANNOUNCE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [entryId, speakKey, dispatch]);
}
