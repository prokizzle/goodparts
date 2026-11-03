import { useRootNavigationState, useRoute } from 'expo-router';

/**
 * The back control's label on the detail screens (goodparts-avw, HIG-02).
 *
 * The label names where Back goes, read from navigation state rather than written as a literal:
 * the tab's title when the screen was opened from a tab, and no label otherwise. With no label,
 * the control is a bare chevron and VoiceOver says "Back". It used to always say "Journal" (or
 * "Parts", "Mentions", "Insights"), even when Back returned to a part, an insight or Activity.
 *
 * Temporary by design: goodparts-qzz moves these screens to the native-stack header, which
 * supplies the previous title itself. Deleting this file and its four call sites is the cleanup.
 */

type NavRoute = { key: string; name: string; state?: NavState };
type NavState = { index?: number; routes: NavRoute[] };

const TABS_ROUTE = '(tabs)';
const TAB_TITLES: Readonly<Record<string, string>> = {
  journal: 'Journal',
  parts: 'Parts',
  mentions: 'Mentions',
  insights: 'Insights',
};

/** The path of route lists from the root down to the route with `key`, each with its index. */
function pathTo(state: NavState | undefined, key: string): { routes: NavRoute[]; index: number }[] | null {
  if (!state) return null;
  for (let index = 0; index < state.routes.length; index += 1) {
    const route = state.routes[index];
    if (route.key === key) return [{ routes: state.routes, index }];
    const below = pathTo(route.state, key);
    if (below) return [{ routes: state.routes, index }, ...below];
  }
  return null;
}

/**
 * The label for the route with `routeKey`: the title of the tab Back returns to, or null when
 * Back returns anywhere else or the state does not say. Each detail screen sits in its own nested
 * stack, so the previous route is the nearest earlier sibling, looking outward from the route.
 */
export function backLabelFromState(root: NavState | undefined, routeKey: string): string | null {
  const path = pathTo(root, routeKey);
  if (!path) return null;
  for (let level = path.length - 1; level >= 0; level -= 1) {
    const { routes, index } = path[level];
    if (index === 0) continue;
    const previous = routes[index - 1];
    if (previous.name !== TABS_ROUTE) return null;
    const tabs = previous.state;
    if (!tabs || tabs.index === undefined) return null;
    return TAB_TITLES[tabs.routes[tabs.index]?.name ?? ''] ?? null;
  }
  return null;
}

/** The back control's visible label (null for a bare chevron) and its accessibility label. */
export function useBackLabel(): { label: string | null; accessibilityLabel: string } {
  const root = useRootNavigationState() as NavState | undefined;
  const route = useRoute();
  const label = backLabelFromState(root, route.key);
  return { label, accessibilityLabel: label ? `Go back to ${label}` : 'Back' };
}
