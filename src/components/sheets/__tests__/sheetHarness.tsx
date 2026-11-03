/**
 * A fake root stack for sheet-route tests (goodparts-i4h). It renders the screen a sheet's
 * caller lives on, plus whichever sheet route is on top, so a test drives the real bridge:
 * open, props kept current, a choice, Close, and a swipe down (the route unmounting with its
 * entry still held).
 *
 * In the test file:
 *   jest.mock('expo-router', () => require('<path>/sheetHarness').sheetRouterModule());
 */
import { useEffect, useReducer, type ComponentType, type ReactNode } from 'react';

type Listener = () => void;

export const sheetNav = {
  /** The root stack: the screen the caller lives on, '/', then whatever was pushed. */
  stack: ['/'] as string[],
  /** Every href pushed, in order: a sheet route, then whatever a choice opened. */
  pushed: [] as string[],
  listeners: new Set<Listener>(),
  sheetRoutes: new Set<string>(),
  reset() {
    this.stack = ['/'];
    this.pushed = [];
    this.sheetRoutes = new Set();
  },
  notify() {
    for (const listener of this.listeners) listener();
  },
  push(href: string) {
    this.pushed.push(href);
    this.stack.push(href);
    this.notify();
  },
  back() {
    this.stack.pop();
    this.notify();
  },
  /** The system closing the sheet: a swipe down, or the platform back action. */
  swipeDown() {
    this.back();
  },
};

export function sheetRouterModule() {
  const router = {
    push: (href: string) => sheetNav.push(href),
    back: () => sheetNav.back(),
    canGoBack: () => sheetNav.stack.length > 1,
    replace: (href: string) => {
      sheetNav.stack = [href];
      sheetNav.notify();
    },
  };
  return {
    useRouter: () => router,
    useNavigation: () => ({
      isFocused: () => sheetNav.sheetRoutes.has(sheetNav.stack[sheetNav.stack.length - 1] ?? ''),
    }),
    Stack: { Screen: () => null },
  };
}

export function SheetHarness({
  routes,
  children,
}: {
  routes: Record<string, ComponentType>;
  children: ReactNode;
}) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    sheetNav.sheetRoutes = new Set(Object.keys(routes));
    sheetNav.listeners.add(rerender);
    // A child pushed in its own mount effect, which runs before this one: catch up.
    rerender();
    return () => {
      sheetNav.listeners.delete(rerender);
    };
  }, [routes]);
  const top = sheetNav.stack[sheetNav.stack.length - 1];
  const Route = top ? routes[top] : undefined;
  return (
    <>
      {children}
      {Route ? <Route /> : null}
    </>
  );
}
