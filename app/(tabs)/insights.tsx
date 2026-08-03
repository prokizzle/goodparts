import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appTopBarContentOffset } from '../../src/components/navigation/appTopBarMetrics';
import { Typography } from '../../src/design-tokens/typography';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { useRecording } from '../../src/components/recording/RecordingProvider';
import { useTheme } from '../../src/theme/ThemeContext';

export default function InsightsTab() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { insights, isLoading, error } = useJournalStore();
  // Tapping an insight opens a recording flow contextualized by it (GOO-317).
  const { openInsightRecord } = useRecording();

  return (
    <ScrollView contentContainerStyle={{ paddingTop: appTopBarContentOffset(insets.top) + 10, paddingBottom: 120 }} style={{ backgroundColor: colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>INSIGHTS</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>Quiet observations<Text style={{ color: colors.accent }}>.</Text></Text>
      </View>
      {error && insights.length > 0 && (
        <RefreshErrorBanner onRetry={() => { void useJournalStore.getState().initialize(); }} />
      )}
      {insights.length === 0 ? (
        <CollectionStateView
          isLoading={isLoading}
          error={error}
          emptyText="No insights yet. Keep journaling and patterns will surface here as your entries are analyzed."
          onRetry={() => { void useJournalStore.getState().initialize(); }}
        />
      ) : (
        insights.map((insight) => (
          <TouchableOpacity
            key={insight.id}
            style={[styles.card]}
            activeOpacity={0.74}
            onPress={() => openInsightRecord(insight)}
            accessibilityRole="button"
            accessibilityLabel={`Reflect on: ${insight.title}`}
          >
            <Text style={[Typography.sectionEyebrow, { color: insight.accentColor || colors.accent, marginBottom: 4 }]}>{insight.type.toUpperCase()}</Text>
            <Text style={[Typography.title2, { fontSize: 20 }]}>{insight.title}</Text>
            <Text style={[Typography.subheadline, { marginTop: 6, color: colors.textSecondary }]}>{insight.body}</Text>
            <View style={styles.reflectRow}>
              <GoodPartsIcon name="micFill" size={13} color={colors.accent} />
              <Text style={[Typography.caption, { color: colors.accent }]}>Reflect on this</Text>
            </View>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}
const makeStyles = (c: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  card: { marginHorizontal: 18, marginBottom: 12, padding: 18, borderRadius: 18, backgroundColor: c.surfaceCard, borderWidth: 0.5, borderColor: c.hairline },
  reflectRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
});
