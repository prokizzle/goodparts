import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appTopBarContentOffset } from './appTopBarMetrics';

/**
 * How far down a screen's content must start, given a top bar whose height changes
 * (GOO-368).
 *
 * `AppTopBar` is `position: absolute`, so it draws over the screens rather than pushing
 * them down, and every tab compensates with a paddingTop. That worked while the bar was a
 * fixed 54 — and broke the moment the peek region was added, because the peek makes the
 * bar taller without telling anyone. The peek was then drawn over the first rows of the
 * very content it was reporting on.
 *
 * MEASURED rather than computed. The region has at least three heights — absent, a
 * one-line strip, and a failed take carrying two lines plus Retry/Discard — and a table of
 * constants would have to be kept in step with three components' padding forever. `onLayout`
 * cannot drift.
 *
 * The drawer is deliberately NOT measured: it is an overlay the user opens, and pushing
 * every screen down when it opens would make the tap that opens it also scroll the page.
 */

interface AppTopBarInsetValue {
  /** Current height of the peek region, 0 when nothing is showing. */
  peekHeight: number;
  setPeekHeight: (height: number) => void;
}

const AppTopBarInsetContext = createContext<AppTopBarInsetValue>({
  peekHeight: 0,
  setPeekHeight: () => {},
});

export function AppTopBarInsetProvider({ children }: { children: ReactNode }) {
  const [peekHeight, setHeight] = useState(0);
  // Sanitize BEFORE the equality check, not after. `current === height` is what suppresses
  // no-op re-reports — onLayout fires on every re-render of the measured view — but
  // `NaN === NaN` is false, so an unsanitized NaN would fail the check every single time,
  // set state on every layout pass, and spin: re-render, onLayout, setState, re-render.
  // Flooring here also means the value handed to consumers is always a usable length,
  // rather than relying on every reader to defend itself.
  const setPeekHeight = useCallback((height: number) => {
    const safe = Number.isFinite(height) && height > 0 ? height : 0;
    setHeight((current) => (current === safe ? current : safe));
  }, []);
  const value = useMemo(() => ({ peekHeight, setPeekHeight }), [peekHeight, setPeekHeight]);
  return <AppTopBarInsetContext.Provider value={value}>{children}</AppTopBarInsetContext.Provider>;
}

/** For `AppTopBar` to publish what it just laid out. */
export function useAppTopBarInset(): AppTopBarInsetValue {
  return useContext(AppTopBarInsetContext);
}

/**
 * The paddingTop a tab screen should use.
 *
 * Replaces `appTopBarContentOffset(insets.top)` at the call sites — same value when no
 * peek is showing, and correct when one is.
 */
export function useAppTopBarContentOffset(): number {
  const insets = useSafeAreaInsets();
  const { peekHeight } = useAppTopBarInset();
  return appTopBarContentOffset(insets.top, peekHeight);
}
