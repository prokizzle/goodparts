import { useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { useRouter } from 'expo-router';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';
import { mentionSubtypeLabel } from '../../src/components/mention/mentionLabel';
import { PersonMergeCandidateBanner } from '../../src/components/mention/PersonMergeCandidateBanner';
import { mentionTypeGlyph } from '../../src/components/mentionTypeGlyph';
import { FilterChip } from '../../src/components/journal';
import { filterMentionsByKind, mentionKindChips, resolveKindFilter, type MentionKindFilter } from '../../src/components/mention/mentionKindFilter';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { useTheme } from '../../src/theme/ThemeContext';
import { Radius } from '../../src/design-tokens/spacing';

export default function MentionsTab() {
  // Tracks the peek region's height, so a transcribing strip cannot draw over the
  // first rows of this screen (GOO-368).
  const topOffset = useAppTopBarContentOffset();
  const router = useRouter();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const { mentions, isLoading, error } = useJournalStore();
  // GOO-458: kind rail. Chips exist only when more than one kind does; the
  // selected filter narrows the list below.
  const [kindFilter, setKindFilter] = useState<MentionKindFilter>('all');
  const chips = mentionKindChips(mentions);
  const active = resolveKindFilter(chips, kindFilter);
  const visibleMentions = filterMentionsByKind(mentions, active);
  return (
    <ScrollView contentContainerStyle={{ paddingTop: topOffset + 10, paddingBottom: 120 }} style={{ backgroundColor: colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>MENTIONS</Text>
        {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
            (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
        <Text style={[type.display, { fontSize: 32, marginTop: 4 }]}>{isLoading && mentions.length === 0 ? 'Mentions' : `${mentions.length} mentions`}<Text style={{ color: colors.accent }}>.</Text></Text>
      </View>
      {/* "These two might be the same person — merge?" (GOO-330), surfaced here so
          it's actionable without opening a mention. */}
      <PersonMergeCandidateBanner />
      {chips.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.kindRail}>
          {chips.map((chip) => (
            <FilterChip
              key={chip.key}
              label={`${chip.label} · ${chip.count}`}
              active={active === chip.key}
              onPress={() => setKindFilter(chip.key)}
            />
          ))}
        </ScrollView>
      )}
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
        visibleMentions.map((m) => {
          const kindGlyph = mentionTypeGlyph(m.type);
          return (
          <TouchableOpacity
            key={m.id}
            style={styles.card}
            activeOpacity={0.74}
            onPress={() => router.push({ pathname: '/mention/[id]', params: { id: m.id } })}
            accessibilityRole="button"
            accessibilityLabel={`Open the ${m.name || m.canonicalName || 'unnamed'} mention`}
          >
            <View style={styles.row}>
              {/* GOO-438: the tint FILL stays accent, but the glyph/initial inside
                  is content (it identifies the mention) — accentText, which also
                  clears 4.5:1 on the composited accent+'28' tint. */}
              <View style={[styles.avatar, { backgroundColor: colors.accent + '28' }]}>
                {kindGlyph ? (
                  <GoodPartsIcon name={kindGlyph} size={18} color={colors.accentText} />
                ) : (
                  <Text style={[type.title2, { color: colors.accentText }]}>{(m.name || m.canonicalName || '?')[0].toUpperCase()}</Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={type.title3}>{m.name || m.canonicalName}</Text>
                <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>{mentionSubtypeLabel(m)}{m.frequency != null ? ` · ${m.frequency} entries` : ''}</Text>
              </View>
            </View>
          </TouchableOpacity>
          );
        })
      )}
    </ScrollView>
  );
}
const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  kindRail: { flexDirection: 'row', gap: 8, paddingHorizontal: 24, paddingBottom: 12 },
  card: { marginHorizontal: 18, marginBottom: 10, padding: 16, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard, borderWidth: 0.5, borderColor: colors.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
