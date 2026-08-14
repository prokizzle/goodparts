import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { useRouter } from 'expo-router';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';
import { CollectionStatsCard } from '../../src/components/CollectionStatsCard';
import { partsStats } from '../../src/components/collectionStats';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { partRoleGlyph, partRoleLabel } from '../../src/components/partRoleGlyph';
import { roleCategoryToColor } from '../../src/design-tokens/colors';
import { useTheme } from '../../src/theme/ThemeContext';

export default function PartsTab() {
  // Tracks the peek region's height, so a transcribing strip cannot draw over the
  // first rows of this screen (GOO-368).
  const topOffset = useAppTopBarContentOffset();
  const router = useRouter();
  const { colors, type } = useTheme();
  const { parts, isLoading, error } = useJournalStore();
  return (
    <ScrollView contentContainerStyle={{ paddingTop: topOffset + 10, paddingBottom: 120 }} style={{ backgroundColor: colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>PARTS</Text>
        {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
            (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
        <Text style={[type.display, { fontSize: 32, marginTop: 4 }]}>{isLoading && parts.length === 0 ? 'Parts' : `${parts.length} parts`}<Text style={{ color: colors.accent }}>.</Text></Text>
        <Text style={[type.subheadline, { marginTop: 4, color: colors.textSecondary }]}>Each carries something. Tap to explore.</Text>
      </View>
      {parts.length > 0 && <CollectionStatsCard stats={partsStats(parts)} />}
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
          <TouchableOpacity
            key={p.id}
            style={[styles.card, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}
            activeOpacity={0.74}
            onPress={() => router.push({ pathname: '/part/[id]', params: { id: p.id } })}
            accessibilityRole="button"
            accessibilityLabel={`Open the ${p.name} part, ${partRoleLabel(p.roleCategory)}`}
          >
            <View style={styles.row}>
              {/* Part names all start with "The"; show the role glyph, not a monogram. */}
              {/* GOO-437: role-hued theme fallback at render time. The old
                  `p.color || colors.primary` primary fallback was dead code —
                  the mapper used to bake a role hex into p.color — so the role
                  fallback here is what preserves the rendered light appearance
                  now that the model carries the server color or nothing. */}
              <View style={[styles.avatar, { backgroundColor: (p.color || roleCategoryToColor(colors, p.roleCategory)) + '22' }]}>
                <GoodPartsIcon name={partRoleGlyph(p.roleCategory)} size={22} color={p.color || roleCategoryToColor(colors, p.roleCategory)} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[type.title2, { fontSize: 20 }]}>{p.name}</Text>
                <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>
                  {p.roleCategory}{p.frequency != null ? ` · ${p.frequency} entries` : ''}
                </Text>
              </View>
            </View>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  card: { marginHorizontal: 18, marginBottom: 10, padding: 16, borderRadius: 14, borderWidth: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
