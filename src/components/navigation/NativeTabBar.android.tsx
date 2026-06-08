import { StyleSheet } from 'react-native';
import {
  Host,
  SegmentedButton,
  SingleChoiceSegmentedButtonRow,
  Text,
} from '@expo/ui/jetpack-compose';
import { fillMaxWidth, padding } from '@expo/ui/jetpack-compose/modifiers';
import { TAB_CONFIG, TAB_COLORS } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';

export function NativeTabBar(props: NativeTabBarProps) {
  const routes = visibleTabRoutes(props.state);
  const selected = selectedTabName(props.state);

  return (
    <Host style={styles.host} seedColor={TAB_COLORS.active} colorScheme="light">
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
                activeContainerColor: `${TAB_COLORS.active}24`,
                activeContentColor: TAB_COLORS.active,
                inactiveContentColor: TAB_COLORS.inactive,
                inactiveContainerColor: TAB_COLORS.surface,
              }}
            >
              <SegmentedButton.Label>
                <Text
                  color={active ? TAB_COLORS.active : TAB_COLORS.inactive}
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
    height: 72,
    backgroundColor: 'transparent',
  },
});
