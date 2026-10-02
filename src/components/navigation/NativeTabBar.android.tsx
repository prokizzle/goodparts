import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Host, Icon, NavigationBar, NavigationBarItem, Text } from '@expo/ui/jetpack-compose';
import { fillMaxWidth } from '@expo/ui/jetpack-compose/modifiers';
import { useTheme } from '../../theme/ThemeContext';
import { TAB_CONFIG, makeTabColors } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';
import { tabBarHostHeight } from './tabBarMetrics';

// GOO-924: a Material 3 NavigationBar (icon above a short label), the standard Android bottom
// navigation. It replaced a SingleChoiceSegmentedButtonRow whose four segments put icon, gap,
// label and the selected check mark side by side: on a 360–412dp phone each segment got about
// 90dp and "Mentions" wrapped onto two lines.
export function NativeTabBar(props: NativeTabBarProps) {
  const { colors, resolved } = useTheme();
  const tabColors = makeTabColors(colors);
  const routes = visibleTabRoutes(props.state);
  const selected = selectedTabName(props.state);
  // SDK 57 forces edge-to-edge, so the system navigation bar draws over the app. The
  // Compose Host never pads for it (HostView.kt uses window insets only to clamp size),
  // so the Host grows by the bottom inset itself and keeps the items out from under the
  // nav bar (GOO-481). Prefer the insets react-navigation resolved for this tab bar; fall
  // back to the provider's value when rendered outside a navigator.
  const safeArea = useSafeAreaInsets();
  const bottomInset = props.insets?.bottom ?? safeArea.bottom;

  return (
    <Host
      style={[styles.host, { height: tabBarHostHeight(bottomInset, 'android') }]}
      seedColor={tabColors.active}
      colorScheme={resolved}
    >
      <NavigationBar
        containerColor={tabColors.surface}
        contentColor={tabColors.inactive}
        // Tonal elevation tints the container toward the seed colour; the bar should be
        // exactly the floating surface tier the iOS bar uses (GOO-449).
        tonalElevation={0}
        modifiers={[fillMaxWidth()]}
      >
        {routes.map((route) => {
          const tab = TAB_CONFIG[route.name as keyof typeof TAB_CONFIG];
          const active = selected === route.name;
          return (
            <NavigationBarItem
              key={route.key}
              selected={active}
              onClick={() => navigateToTab(props, route.name)}
              colors={{
                selectedIconColor: tabColors.active,
                selectedTextColor: tabColors.active,
                selectedIndicatorColor: `${tabColors.active}24`,
                unselectedIconColor: tabColors.inactive,
                unselectedTextColor: tabColors.inactive,
              }}
            >
              <NavigationBarItem.Icon>
                {/* GOO-502: generated Ionicons-shape drawables (tabConfig.androidIcon). */}
                <Icon
                  source={tab.androidIcon}
                  size={24}
                  tint={active ? tabColors.active : tabColors.inactive}
                />
              </NavigationBarItem.Icon>
              <NavigationBarItem.Label>
                {/* One line at any width or font scale: an ellipsis beats a label that
                    wraps out of the 80dp bar. */}
                <Text
                  color={active ? tabColors.active : tabColors.inactive}
                  maxLines={1}
                  softWrap={false}
                  overflow="ellipsis"
                  style={{ typography: 'labelMedium', fontWeight: active ? '700' : '500' }}
                >
                  {tab.label}
                </Text>
              </NavigationBarItem.Label>
            </NavigationBarItem>
          );
        })}
      </NavigationBar>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: {
    backgroundColor: 'transparent',
  },
});
