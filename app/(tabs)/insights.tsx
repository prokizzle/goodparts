import { ScrollView, View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';

export default function InsightsTab() {
  const insets = useSafeAreaInsets();
  const { insights, isLoading, error } = useJournalStore();

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }} style={{ backgroundColor: Colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>INSIGHTS</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>Quiet observations<Text style={{ color: Colors.accent }}>.</Text></Text>
      </View>
      {error && insights.length > 0 && (
        <RefreshErrorBanner onRetry={() => { void useJournalStore.getState().initialize(); }} />
      )}
      {insights.length === 0 ? (
        <CollectionStateView
          isLoading={isLoading}
          error={error}
          emptyText="No insights yet. Keep journaling — patterns will surface here as your entries are analyzed."
          onRetry={() => { void useJournalStore.getState().initialize(); }}
        />
      ) : (
        insights.map((insight) => (
          <View key={insight.id} style={[styles.card]}>
            <Text style={[Typography.sectionEyebrow, { color: insight.accentColor || Colors.accent, marginBottom: 4 }]}>{insight.type.toUpperCase()}</Text>
            <Text style={[Typography.title2, { fontSize: 20 }]}>{insight.title}</Text>
            <Text style={[Typography.subheadline, { marginTop: 6, color: Colors.textSecondary }]}>{insight.body}</Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  card: { marginHorizontal: 18, marginBottom: 12, padding: 18, borderRadius: 18, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
});
