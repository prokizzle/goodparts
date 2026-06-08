import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { TAB_CONFIG, TAB_COLORS } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';

export function NativeTabBar(props: NativeTabBarProps) {
  const routes = visibleTabRoutes(props.state);
  const selected = selectedTabName(props.state);

  return (
    <View style={styles.bar}>
      {routes.map((route) => {
        const tab = TAB_CONFIG[route.name as keyof typeof TAB_CONFIG];
        const active = selected === route.name;
        return (
          <TouchableOpacity
            key={route.key}
            onPress={() => navigateToTab(props, route.name)}
            style={[styles.item, active && styles.itemActive]}
            activeOpacity={0.72}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.label, active && styles.labelActive]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 68,
    marginHorizontal: 16,
    marginBottom: 18,
    borderRadius: 32,
    backgroundColor: TAB_COLORS.surface,
    borderWidth: 0.5,
    borderColor: TAB_COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    gap: 4,
  },
  item: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemActive: {
    backgroundColor: `${Colors.primary}16`,
  },
  label: {
    fontFamily: Typography.tabLabel.fontFamily,
    fontSize: 11,
    fontWeight: '700',
    color: TAB_COLORS.inactive,
  },
  labelActive: {
    color: TAB_COLORS.active,
  },
});
