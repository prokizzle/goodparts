import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../src/design-tokens/colors';
import { Typography } from '../src/design-tokens/typography';
import { SectionHead, SurfaceCard } from '../src/components/primitives';
import { useJournalStore } from '../src/store/journalStore';
import { selectGeneratedPrompts } from '../src/store/journalStoreSelectors';
import type { GeneratedPrompt } from '../src/components/journal/promptGenerator';

const GROUPS: ReadonlyArray<{ source: GeneratedPrompt['source']; label: string }> = [
  { source: 'part', label: 'From your parts' },
  { source: 'person', label: 'People & places' },
  { source: 'general', label: 'General' },
];

export default function PromptsLibrary() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const prompts = useJournalStore(selectGeneratedPrompts);

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 60 }}
      style={{ backgroundColor: Colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>{'← Settings'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        <Text style={Typography.title2}>Prompts</Text>
        <Text style={[Typography.subheadline, { marginTop: 4 }]}>
          Drawn from your parts and the people you mention.
        </Text>

        {GROUPS.map(({ source, label }) => {
          const group = prompts.filter((p) => p.source === source);
          if (group.length === 0) return null;
          return (
            <View key={source}>
              <SectionHead title={label} style={styles.section} />
              <View style={styles.list}>
                {group.map((p) => (
                  <SurfaceCard key={p.id} style={styles.card}>
                    <Text style={Typography.body}>{p.text}</Text>
                  </SurfaceCard>
                ))}
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 4 },
  backBtn: { paddingVertical: 6, paddingRight: 12, alignSelf: 'flex-start' },
  backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: Colors.textSecondary },
  body: { paddingHorizontal: 18 },
  section: { paddingHorizontal: 0, paddingTop: 22, paddingBottom: 8 },
  list: { gap: 10 },
  card: { padding: 16 },
});
