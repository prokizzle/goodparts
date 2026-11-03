import { useEffect, useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';

/**
 * Presents a component's sheet as a native formSheet route (goodparts-i4h, HIG-10, MOT-05).
 *
 * The sheets used to be transparent Modals that faded in, with no detents and no swipe to
 * dismiss. A formSheet route gets the system sheet: it rises, it has a grabber and detents,
 * and a swipe down closes it. A route cannot take closures or live React state through its
 * URL params, though, and these sheets need both: the relationship picker's hold changes while
 * it is open, and every choice calls back into the screen that opened it.
 *
 * So the caller keeps its `visible` prop API and hands its props to this store, and the route
 * renders whatever the store holds for its id. A close is either:
 * - the route's own (a choice, Close, or a swipe down), which clears the entry first, so the
 *   caller hears exactly one callback; or
 * - the caller's (`visible` turns false), which clears the entry, and the route goes back.
 */

/** Each id is its route's name, so an id and its href read as one pair. */
export type SheetId = 'more-ways' | 'relationship-picker';

/** Every sheet's props carry the dismissal the route calls on a swipe down. */
export interface SheetEntry {
  onDismiss: () => void;
}

interface SheetStore {
  entries: Partial<Record<SheetId, SheetEntry>>;
}

export const useSheetStore = create<SheetStore>(() => ({ entries: {} }));

/** Same keys, each value the same reference. */
function shallowEqual(a: object, b: object): boolean {
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every((key) => Object.is(a[key as keyof typeof a], b[key as keyof typeof b]));
}

/**
 * The caller writes its props on every render while open. An unchanged set (shallow-equal) is
 * skipped, so the route does not re-render for a caller render that changed nothing it shows.
 */
export function setSheetEntry(id: SheetId, entry: SheetEntry): void {
  const current = useSheetStore.getState().entries[id];
  if (current && shallowEqual(current, entry)) return;
  useSheetStore.setState((state) => ({ entries: { ...state.entries, [id]: entry } }));
}

/** Removes the entry and returns what it held, so a close knows whether it was the first. */
export function takeSheetEntry(id: SheetId): SheetEntry | undefined {
  const entry = useSheetStore.getState().entries[id];
  if (!entry) return undefined;
  useSheetStore.setState((state) => {
    const { [id]: _removed, ...rest } = state.entries;
    return { entries: rest };
  });
  return entry;
}

/** The route's view of its entry: re-renders when the caller's props change. */
export function useSheetEntry<P extends SheetEntry>(id: SheetId): P | undefined {
  return useSheetStore((state) => state.entries[id]) as P | undefined;
}

/**
 * The caller's side. Pushes the sheet route when `visible` turns true, keeps the route's props
 * current while it is open, and clears them when `visible` turns false or the caller unmounts.
 * `push` is the router's push, passed in so the hook stays testable.
 */
export function useSheetRoute<P extends SheetEntry>(
  id: SheetId,
  href: string,
  visible: boolean,
  props: P,
  push: (href: string) => void,
): void {
  const shown = useRef(false);

  // Before paint and on every render while open, so the route never shows stale props.
  useLayoutEffect(() => {
    if (visible) setSheetEntry(id, props);
  });

  useEffect(() => {
    if (visible && !shown.current) push(href);
    if (!visible && shown.current) takeSheetEntry(id);
    shown.current = visible;
  }, [visible, id, href, push]);

  useEffect(
    () => () => {
      if (shown.current) takeSheetEntry(id);
    },
    [id],
  );
}
