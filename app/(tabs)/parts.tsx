import { ScrollView, View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';

export default function PartsTab() {
  const insets = useSafeAreaInsets();
  const { parts, isLoading, error } = useJournalStore();
  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }} style={{ backgroundColor: Colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>PARTS</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>{isLoading && parts.length === 0 ? 'Parts' : `${parts.length} parts`}<Text style={{ color: Colors.accent }}>.</Text></Text>
        <Text style={[Typography.subheadline, { marginTop: 4, color: Colors.textSecondary }]}>Each carries something. Tap to explore.</Text>
      </View>
      {error && parts.length > 0 && (
        <RefreshErrorBanner onRetry={() => { void useJournalStore.getState().initialize(); }} />
      )}
      {parts.length === 0 ? (
        <CollectionStateView
          isLoading={isLoading}
          error={error}
          emptyText="No parts yet. As you journal, the parts you mention will gather here."
          onRetry={() => { void useJournalStore.getState().initialize(); }}
        />
      ) : (
        parts.map((p) => (
          <View key={p.id} style={styles.card}>
            <View style={styles.row}>
              <View style={[styles.avatar, { backgroundColor: (p.color || Colors.primary) + '22' }]}>
                <Text style={[Typography.title2, { color: p.color || Colors.primary, fontSize: 20 }]}>{(p.name || '?')[0]}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[Typography.title2, { fontSize: 20 }]}>{p.name}</Text>
                <Text style={[Typography.caption, { color: Colors.textMuted, marginTop: 2 }]}>
                  {p.roleCategory}{p.frequency != null ? ` · ${p.frequency} entries` : ''}
                </Text>
              </View>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  card: { marginHorizontal: 18, marginBottom: 10, padding: 16, borderRadius: 14, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
