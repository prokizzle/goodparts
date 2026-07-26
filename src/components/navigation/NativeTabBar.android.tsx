import { StyleSheet } from 'react-native';
import {
  Host,
  SegmentedButton,
  SingleChoiceSegmentedButtonRow,
  Text,
} from '@expo/ui/jetpack-compose';
import { fillMaxWidth, padding } from '@expo/ui/jetpack-compose/modifiers';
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
    <Host style={styles.host} seedColor={tabColors.active} colorScheme={resolved}>
      <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth(), padding(16, 8, 16, 10)]}>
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
                <Text
                  color={active ? tabColors.active : tabColors.inactive}
                  style={{ typography: 'labelMedium', fontWeight: '700' }}
                >
                  {tab.label}
                </Text>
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
    height: TAB_BAR_HEIGHT.android,
    backgroundColor: 'transparent',
  },
});
