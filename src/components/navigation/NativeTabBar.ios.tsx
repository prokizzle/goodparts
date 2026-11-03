import { useRef } from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Host, TabView, Text, VStack } from '@expo/ui/swift-ui';
import { tabViewStyle, tint } from '@expo/ui/swift-ui/modifiers';
import { useTheme } from '../../theme/ThemeContext';
import { TAB_CONFIG, makeTabColors } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';
import { tabBarHostHeight } from './tabBarMetrics';

export function NativeTabBar(props: NativeTabBarProps) {
  const { colors, resolved } = useTheme();
  const fallbackInsets = useSafeAreaInsets();
  const bottomInset = props.insets?.bottom ?? fallbackInsets.bottom;
  const tabColors = makeTabColors(colors);
  const routes = visibleTabRoutes(props.state);
  const selected = selectedTabName(props.state);

  // The TabView runs uncontrolled so a tap on the current tab reaches onSelectionChange: a
  // controlled `selection` drops a same-value set natively, and the reselect that scrolls a tab
  // to the top would never arrive (goodparts-avw, HIG-06). When JS changes the tab itself (a
  // deep link, navigateToTab from code), the native view has not moved, so it remounts on the
  // new selection instead.
  const nativeSelection = useRef(selected);
  const mount = useRef(0);
  if (nativeSelection.current !== selected) {
    nativeSelection.current = selected;
    mount.current += 1;
  }

  return (
    <Host
      style={[styles.host, { height: tabBarHostHeight(bottomInset, 'ios') }]}
      colorScheme={resolved}
    >
      <TabView
        key={mount.current}
        defaultSelection={selected}
        onSelectionChange={(routeName) => {
          nativeSelection.current = routeName;
          navigateToTab(props, routeName);
        }}
        modifiers={[tabViewStyle({ type: 'automatic' }), tint(tabColors.active)]}
      >
        {routes.map((route) => {
          const tab = TAB_CONFIG[route.name as keyof typeof TAB_CONFIG];
          return (
            <TabView.Tab
              key={route.key}
              value={route.name}
              label={tab.label}
              systemImage={tab.iosSymbol}
            >
              <VStack>
                <Text />
              </VStack>
            </TabView.Tab>
          );
        })}
      </TabView>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: {
    backgroundColor: 'transparent',
  },
});
