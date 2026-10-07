import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { HitTarget, Spacing } from '../src/design-tokens/spacing';
import { ActiveOpacity } from '../src/design-tokens/interaction';
import { SystemRelationships } from '../src/components/system/SystemRelationships';
import { SYSTEM_COPY } from '../src/components/system/systemRows';

export default function SystemScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[
      styles.body, { paddingTop: insets.top, paddingBottom: insets.bottom + Spacing.xxxl },
    ]}>
      <TouchableOpacity activeOpacity={ActiveOpacity} style={styles.back} accessibilityRole="button"
        accessibilityLabel="Go back to Parts" onPress={() => router.back()}>
        <Text style={[type.callout, { color: colors.textSecondary }]}>Parts</Text>
      </TouchableOpacity>
      <View><Text style={type.title2}>{SYSTEM_COPY.title}</Text></View>
      <SystemRelationships />
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.screenHorizontal },
  back: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: Spacing.md },
});
