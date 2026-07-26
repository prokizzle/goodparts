import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { TAB_CONFIG, makeTabColors } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';
import { TAB_BAR_HEIGHT, TAB_BAR_BASE_MARGIN_BOTTOM } from './tabBarMetrics';

export function NativeTabBar(props: NativeTabBarProps) {
  const { colors } = useTheme();
  const tabColors = makeTabColors(colors);
  const styles = makeStyles(colors, tabColors);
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

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  tabColors: ReturnType<typeof makeTabColors>,
) =>
  StyleSheet.create({
    bar: {
      height: TAB_BAR_HEIGHT.base,
      marginHorizontal: 16,
      marginBottom: TAB_BAR_BASE_MARGIN_BOTTOM,
      borderRadius: 32,
      backgroundColor: tabColors.surface,
      borderWidth: 0.5,
      borderColor: tabColors.border,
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
      backgroundColor: `${colors.primary}16`,
    },
    label: {
      fontFamily: Typography.tabLabel.fontFamily,
      fontSize: 11,
      fontWeight: '700',
      color: tabColors.inactive,
    },
    labelActive: {
      color: tabColors.active,
    },
  });
