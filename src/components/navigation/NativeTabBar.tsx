import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { TAB_CONFIG, makeTabColors } from './tabConfig';
import { NativeTabBarProps, navigateToTab, selectedTabName, visibleTabRoutes } from './tabBarUtils';
import { TAB_BAR_HEIGHT, tabBarBaseMarginBottom } from './tabBarMetrics';

export function NativeTabBar(props: NativeTabBarProps) {
  const { colors, type } = useTheme();
  const tabColors = makeTabColors(colors);
  const styles = makeStyles(colors, tabColors, type);
  const routes = visibleTabRoutes(props.state);
  const selected = selectedTabName(props.state);
  // The bar floats above the screen edge, so its margin has to clear the home
  // indicator / gesture bar too. Prefer the insets react-navigation resolved for this
  // tab bar; fall back to the provider's value outside a navigator (mirrors Android).
  const safeArea = useSafeAreaInsets();
  const bottomInset = props.insets?.bottom ?? safeArea.bottom;

  return (
    <View style={[styles.bar, { marginBottom: tabBarBaseMarginBottom(bottomInset) }]}>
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
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    bar: {
      height: TAB_BAR_HEIGHT.base,
      marginHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      backgroundColor: tabColors.surface,
      borderWidth: 0.5,
      borderColor: tabColors.border,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Spacing.sm,
      gap: Spacing.xs,
    },
    item: {
      flex: 1,
      minHeight: HitTarget,
      borderRadius: Radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    itemActive: {
      backgroundColor: `${colors.primary}16`,
    },
    label: {
      fontFamily: type.tabLabel.fontFamily,
      fontSize: 11,
      fontWeight: '700',
      color: tabColors.inactive,
    },
    labelActive: {
      color: tabColors.active,
    },
  });
