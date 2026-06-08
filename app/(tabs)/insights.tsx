import { ScrollView, View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { Insight, INSIGHTS } from '../../src/data/model';
import { useJournalStore } from '../../src/store/journalStore';

export default function InsightsTab() {
  const insets = useSafeAreaInsets();
  const { insights: liveInsights } = useJournalStore();
  const insights = liveInsights.length > 0 ? liveInsights : INSIGHTS;

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }} style={{ backgroundColor: Colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>INSIGHTS</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>Quiet observations<Text style={{ color: Colors.accent }}>.</Text></Text>
      </View>
      <View style={styles.summaryCard}>
        <Text style={[Typography.sectionEyebrow, { color: Colors.accent, marginBottom: 8 }]}>WEEK OF MAY 12</Text>
        <Text style={[Typography.display, { fontSize: 44, color: Colors.accent }]}>7</Text>
        <Text style={[Typography.subheadline, { marginTop: 4, color: Colors.selfEnergy }]}>entries  +2 from last week</Text>
      </View>
      {insights.map((insight: Insight) => (
        <View key={insight.id} style={[styles.card]}>
          <Text style={[Typography.sectionEyebrow, { color: insight.accentColor || Colors.accent, marginBottom: 4 }]}>{insight.type.toUpperCase()}</Text>
          <Text style={[Typography.title2, { fontSize: 20 }]}>{insight.title}</Text>
          <Text style={[Typography.subheadline, { marginTop: 6, color: Colors.textSecondary }]}>{insight.body}</Text>
        </View>
      ))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  summaryCard: { marginHorizontal: 18, marginBottom: 16, padding: 20, borderRadius: 20, backgroundColor: Colors.surfaceCard, alignItems: 'center', borderWidth: 0.5, borderColor: Colors.hairline },
  card: { marginHorizontal: 18, marginBottom: 12, padding: 18, borderRadius: 18, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
});
