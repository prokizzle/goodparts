import { useCallback, useEffect, useRef } from 'react';
import { useNavigation, useRouter } from 'expo-router';
import { takeSheetEntry, useSheetEntry, type SheetEntry, type SheetId } from './sheetBridge';

/**
 * The sheet route's side of the bridge (goodparts-i4h). Renders from the caller's entry, and:
 * - with no entry (the caller closed it, or the route was opened without one, as by a deep
 *   link), leaves: back if it can, else home;
 * - on unmount with the entry still held (a swipe down, the platform back action), tells the
 *   caller it was dismissed. A route that already left takes nothing: an entry by then is a
 *   reopened sheet's;
 * - `close(then)` clears the entry, leaves, and only then runs `then`. A choice's callback may
 *   push a screen, which has to land on the stack under the sheet, not inside it.
 */
export function useSheetRouteHost<P extends SheetEntry>(id: SheetId) {
  const entry = useSheetEntry<P>(id);
  const navigation = useNavigation();
  const router = useRouter();
  // Set by whichever leave runs first, close() or the no-entry effect: neither may repeat it.
  const closing = useRef(false);
  // What the sheet last showed. A close clears the entry before the sheet has animated away,
  // and an empty sheet sliding down would read as a glitch.
  // Once this route has left, an entry under its id belongs to the next sheet: the caller may
  // reopen it while this one still animates away. Neither shown nor taken here.
  const shown = useRef(entry);
  if (entry && !closing.current) shown.current = entry;

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  useEffect(() => {
    if (entry || closing.current || !navigation.isFocused()) return;
    // The sheet still shows its last rows while it animates away; a tap on one must not leave
    // a second time and pop the screen beneath.
    closing.current = true;
    leave();
  }, [entry, navigation, leave]);

  useEffect(
    () => () => {
      if (!closing.current) takeSheetEntry(id)?.onDismiss();
    },
    [id],
  );

  const close = useCallback(
    (then?: () => void) => {
      if (closing.current) return;
      closing.current = true;
      takeSheetEntry(id);
      leave();
      then?.();
    },
    [id, leave],
  );

  return { entry: shown.current, close };
}
