import { useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';

/** Longest wait for the stack's transitionEnd before a screen counts as entered anyway: it never
 *  fires when the screen mounted without a push (App lock's remount, a test). */
export const SCREEN_ENTER_FALLBACK_MS = 600;

type TransitionEvents = {
  addListener: (event: 'transitionEnd', cb: (e: { data?: { closing?: boolean } }) => void) => () => void;
};

/**
 * True once the root stack's push of the screen holding this tab has ended (goodparts-5gj). The
 * splash redirects to the journal with a push, so home's cards mount while the screen is still
 * sliding in; their entrance waits for this, or it plays where nobody sees it. Stays true after:
 * tab returns are not pushes.
 */
export function useScreenEntered(): boolean {
  // The stack's own event, which the untyped root navigation does not list (app/activity).
  const parent = useNavigation().getParent() as unknown as TransitionEvents | undefined;
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (entered) return undefined;
    const enter = () => setEntered(true);
    const unsubscribe = parent?.addListener('transitionEnd', (e) => {
      if (e.data?.closing !== true) enter();
    });
    const timer = setTimeout(enter, SCREEN_ENTER_FALLBACK_MS);
    return () => {
      unsubscribe?.();
      clearTimeout(timer);
    };
  }, [entered, parent]);

  return entered;
}
