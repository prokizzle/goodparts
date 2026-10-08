import { useState } from 'react';

/**
 * The full-disclosure sheet's open state for a screen that shows CloudDisclosureNotice (GOO-1003).
 * Every dismissal (Close, Android back, the iOS page-sheet swipe, all of which call closeFull)
 * bumps focusLinkSignal, so the notice moves screen-reader focus back to 'See details' instead of
 * leaving it on the sheet that just closed.
 */
export function useCloudDisclosureSheet() {
  const [fullOpen, setFullOpen] = useState(false);
  const [focusLinkSignal, setFocusLinkSignal] = useState(0);
  return {
    fullOpen,
    focusLinkSignal,
    openFull: () => setFullOpen(true),
    closeFull: () => {
      setFullOpen(false);
      setFocusLinkSignal((n) => n + 1);
    },
  };
}
