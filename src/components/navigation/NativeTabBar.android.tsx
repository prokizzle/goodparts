import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Host,
  Icon,
  Row,
  SegmentedButton,
  SingleChoiceSegmentedButtonRow,
  Spacer,
  Text,
} from '@expo/ui/jetpack-compose';
import { fillMaxWidth, padding, width } from '@expo/ui/jetpack-compose/modifiers';
import { Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { TAB_CONFIG, makeTabColors } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';
import { tabBarHostHeight } from './tabBarMetrics';

export function NativeTabBar(props: NativeTabBarProps) {
  const { colors, resolved } = useTheme();
  const tabColors = makeTabColors(colors);
  const routes = visibleTabRoutes(props.state);
  const selected = selectedTabName(props.state);
  // SDK 57 forces edge-to-edge, so the system navigation bar draws over the app. The
  // Compose Host never pads for it (HostView.kt uses window insets only to clamp size),
  // so the bar grows by the bottom inset itself — the row stays at the top of the Host
  // and the extra height is what keeps the buttons out from under the nav bar (GOO-481).
  // Prefer the insets react-navigation resolved for this tab bar; fall back to the
  // provider's value when rendered outside a navigator.
  const safeArea = useSafeAreaInsets();
  const bottomInset = props.insets?.bottom ?? safeArea.bottom;

  return (
    <Host
      style={[styles.host, { height: tabBarHostHeight(bottomInset, 'android') }]}
      seedColor={tabColors.active}
      colorScheme={resolved}
    >
      <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth(), padding(Spacing.lg, Spacing.sm, Spacing.lg, Spacing.md)]}>
        {routes.map((route) => {
          const tab = TAB_CONFIG[route.name as keyof typeof TAB_CONFIG];
          const active = selected === route.name;
          return (
            <SegmentedButton
              key={route.key}
              selected={active}
              onClick={() => navigateToTab(props, route.name)}
              colors={{
                activeContainerColor: `${tabColors.active}24`,
                activeContentColor: tabColors.active,
                inactiveContentColor: tabColors.inactive,
                inactiveContainerColor: tabColors.surface,
              }}
            >
              <SegmentedButton.Label>
                {/* GOO-502: iOS shows SF Symbols + labels; parity via the
                    generated Ionicons-shape drawables (tabConfig.androidIcon). */}
                <Row verticalAlignment="center">
                  <Icon
                    source={tab.androidIcon}
                    size={16}
                    tint={active ? tabColors.active : tabColors.inactive}
                  />
                  <Spacer modifiers={[width(Spacing.sm)]} />
                  <Text
                    color={active ? tabColors.active : tabColors.inactive}
                    style={{ typography: 'labelMedium', fontWeight: '700' }}
                  >
                    {tab.label}
                  </Text>
                </Row>
              </SegmentedButton.Label>
            </SegmentedButton>
          );
        })}
      </SingleChoiceSegmentedButtonRow>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: {
    backgroundColor: 'transparent',
  },
});
