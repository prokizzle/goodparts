import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';

export default function MentionsTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { mentions, isLoading, error } = useJournalStore();
  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 120 }} style={{ backgroundColor: Colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[Typography.sectionEyebrow, { color: Colors.textSecondary }]}>MENTIONS</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>{isLoading && mentions.length === 0 ? 'Mentions' : `${mentions.length} mentions`}<Text style={{ color: Colors.accent }}>.</Text></Text>
      </View>
      {error && mentions.length > 0 && (
        <RefreshErrorBanner onRetry={() => { void useJournalStore.getState().initialize(); }} />
      )}
      {mentions.length === 0 ? (
        <CollectionStateView
          isLoading={isLoading}
          error={error}
          emptyText="No mentions yet. People, places, and situations you talk about will show up here."
          onRetry={() => { void useJournalStore.getState().initialize(); }}
        />
      ) : (
        mentions.map((m) => (
          <TouchableOpacity
            key={m.id}
            style={styles.card}
            activeOpacity={0.74}
            onPress={() => router.push({ pathname: '/mention/[id]', params: { id: m.id } })}
            accessibilityLabel={`Open the ${m.name || m.canonicalName || 'unnamed'} mention`}
          >
            <View style={styles.row}>
              <View style={[styles.avatar, { backgroundColor: Colors.accent + '28' }]}>
                <Text style={[Typography.title2, { color: Colors.accent }]}>{(m.name || '?')[0]}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[Typography.title2, { fontSize: 18 }]}>{m.name || m.canonicalName}</Text>
                <Text style={[Typography.caption, { color: Colors.textMuted, marginTop: 2 }]}>{m.type || 'person'}{m.frequency != null ? ` · ${m.frequency} entries` : ''}</Text>
              </View>
            </View>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  card: { marginHorizontal: 18, marginBottom: 10, padding: 16, borderRadius: 14, backgroundColor: Colors.surfaceCard, borderWidth: 0.5, borderColor: Colors.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
