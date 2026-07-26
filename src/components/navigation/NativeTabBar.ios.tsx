import { StyleSheet } from 'react-native';
import { Host, TabView, Text, VStack } from '@expo/ui/swift-ui';
import { tabViewStyle, tint } from '@expo/ui/swift-ui/modifiers';
import { useTheme } from '../../theme/ThemeContext';
import { TAB_CONFIG, makeTabColors } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';
import { TAB_BAR_HEIGHT } from './tabBarMetrics';

export function NativeTabBar(props: NativeTabBarProps) {
  const { colors, resolved } = useTheme();
  const tabColors = makeTabColors(colors);
  const routes = visibleTabRoutes(props.state);
  const selected = selectedTabName(props.state);

  return (
    <Host style={styles.host} colorScheme={resolved}>
      <TabView
        selection={selected}
        onSelectionChange={(routeName) => navigateToTab(props, routeName)}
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
    height: TAB_BAR_HEIGHT.ios,
    backgroundColor: 'transparent',
  },
});
