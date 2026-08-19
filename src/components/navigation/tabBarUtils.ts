import { isGoodPartsTabRoute } from './tabConfig';

type Navigation = {
  emit?: (event: any) => any;
  navigate: (name: any) => void;
};

type Route = {
  key: string;
  name: string;
};

type TabState = {
  index: number;
  routes: Route[];
};

/**
 * The safe-area insets react-navigation hands a custom `tabBar` (BottomTabView passes its
 * resolved SafeAreaInsetsContext value). Optional so the pure helpers and tests can build
 * props without it; the Android variant falls back to `useSafeAreaInsets()` when absent.
 */
export type TabBarInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type NativeTabBarProps = {
  state: TabState;
  navigation: Navigation;
  insets?: TabBarInsets;
};

export function visibleTabRoutes(state: TabState): Route[] {
  return state.routes.filter((route) => isGoodPartsTabRoute(route.name));
}

export function selectedTabName(state: TabState): string {
  const selected = state.routes[state.index]?.name;
  return isGoodPartsTabRoute(selected) ? selected : 'journal';
}

export function navigateToTab(props: NativeTabBarProps, routeName: string) {
  const route = props.state.routes.find((item) => item.name === routeName);
  if (!route) return;

  const event = props.navigation.emit?.({
    type: 'tabPress',
    target: route.key,
    canPreventDefault: true,
  });

  if (!event?.defaultPrevented) {
    props.navigation.navigate(route.name);
  }
}
