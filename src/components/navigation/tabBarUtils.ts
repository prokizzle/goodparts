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

export type NativeTabBarProps = {
  state: TabState;
  navigation: Navigation;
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
