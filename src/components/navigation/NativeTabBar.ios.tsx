import { StyleSheet } from 'react-native';
import { Host, TabView, Text, VStack } from '@expo/ui/swift-ui';
import { tabViewStyle, tint } from '@expo/ui/swift-ui/modifiers';
import { TAB_CONFIG, TAB_COLORS } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';

export function NativeTabBar(props: NativeTabBarProps) {
  const routes = visibleTabRoutes(props.state);
  const selected = selectedTabName(props.state);

  return (
    <Host style={styles.host} colorScheme="light">
      <TabView
        selection={selected}
        onSelectionChange={(routeName) => navigateToTab(props, routeName)}
        modifiers={[tabViewStyle({ type: 'automatic' }), tint(TAB_COLORS.active)]}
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
    height: 88,
    backgroundColor: 'transparent',
  },
});
