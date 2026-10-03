import type { Component, RefObject } from 'react';
import { AccessibilityInfo, findNodeHandle } from 'react-native';

/** Lets a scroll, unmount or transition settle first; Android drops an immediate focus move. */
export const FOCUS_DELAY_MS = 300;

type FindNode = (view: Component | null) => number | null;

/**
 * Moves screen-reader focus to a mounted view after FOCUS_DELAY_MS; a view gone by then is
 * skipped. Returns a cancel for effect cleanup. `find` is injectable for tests only.
 */
export function focusAccessibilityLater(
  ref: RefObject<Component | null>,
  find: FindNode = findNodeHandle as FindNode,
): () => void {
  const timer = setTimeout(() => {
    const tag = find(ref.current);
    if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
  }, FOCUS_DELAY_MS);
  return () => clearTimeout(timer);
}
