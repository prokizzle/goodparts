import { useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { useIsFocused, useRouter } from 'expo-router';
import { useTabScrollToTop } from '../../src/components/navigation/useTabScrollToTop';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';
import { mentionSubtypeLabel } from '../../src/components/mention/mentionLabel';
import { PersonMergeCandidateBanner } from '../../src/components/mention/PersonMergeCandidateBanner';
import { mentionTypeGlyph } from '../../src/components/mentionTypeGlyph';
import { FilterChip } from '../../src/components/journal';
import { filterMentionsByKind, mentionKindChips, resolveKindFilter, type MentionKindFilter } from '../../src/components/mention/mentionKindFilter';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { useTheme } from '../../src/theme/ThemeContext';
import { Radius, Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { entryCountLabel } from '../../src/utils/entryCount';

// Scroll clearance under the floating tab bar, shared by the tab screens' lists.
const TAB_BAR_CLEARANCE = 120;

export default function MentionsTab() {
  // Tracks the peek region's height, so a transcribing strip cannot draw over the
  // first rows of this screen (GOO-368).
  const topOffset = useAppTopBarContentOffset();
  // A tap on this tab while it is in view scrolls it to the top (goodparts-avw).
  const scrollRef = useTabScrollToTop();
  const router = useRouter();
  // Only the tab in view speaks a load error (CollectionStateView).
  const isFocused = useIsFocused();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const { mentions, isLoading, error } = useJournalStore();
  // GOO-458: kind rail. Chips exist only when more than one kind does; the
  // selected filter narrows the list below.
  const [kindFilter, setKindFilter] = useState<MentionKindFilter>('all');
  const chips = mentionKindChips(mentions);
  const active = resolveKindFilter(chips, kindFilter);
  const visibleMentions = filterMentionsByKind(mentions, active);
  // A count is only a fact once a load has succeeded: "0 mentions" over a failed
  // or in-flight load would read as an empty account.
  const countKnown = mentions.length > 0 || (!isLoading && !error);
  const retry = () => { void useJournalStore.getState().initialize(); };
  return (
    <ScrollView ref={scrollRef} contentContainerStyle={{ paddingTop: topOffset + Spacing.sm, paddingBottom: TAB_BAR_CLEARANCE }} style={{ backgroundColor: colors.background }}>
      <View style={styles.header}>
        <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>MENTIONS</Text>
        {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
            (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
        <Text accessibilityRole="header" style={[type.display, styles.title]}>{countKnown ? `${mentions.length} ${mentions.length === 1 ? 'mention' : 'mentions'}` : 'Mentions'}<Text style={{ color: colors.accent }}>.</Text></Text>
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
      {error && mentions.length > 0 && <RefreshErrorBanner onRetry={retry} focused={isFocused} />}
      {mentions.length === 0 ? (
        <CollectionStateView
          focused={isFocused}
          isLoading={isLoading}
          error={error}
          emptyText="No mentions yet. People, places, and situations you talk about will show up here."
          onRetry={retry}
          actionLabel="Record an entry"
          onAction={() => router.navigate('/journal')}
        />
      ) : (
        visibleMentions.map((m) => {
          const kindGlyph = mentionTypeGlyph(m.type);
          return (
          <TouchableOpacity
            key={m.id}
            style={styles.card}
            activeOpacity={ActiveOpacity}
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
              <View style={styles.rowText}>
                <Text numberOfLines={1} style={type.title3}>{m.name || m.canonicalName}</Text>
                <Text numberOfLines={1} style={[type.caption, styles.meta, { color: colors.textMuted }]}>{mentionSubtypeLabel(m)}{m.frequency != null ? ` · ${entryCountLabel(m.frequency)}` : ''}</Text>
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
  header: { paddingHorizontal: Spacing.xxl, paddingBottom: Spacing.lg },
  title: { fontSize: 32, marginTop: Spacing.xs, fontVariant: ['tabular-nums'] },
  kindRail: { flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.xxl, paddingBottom: Spacing.md },
  card: { marginHorizontal: Spacing.screenHorizontal, marginBottom: Spacing.md, padding: Spacing.cardPadding, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard, borderWidth: 0.5, borderColor: colors.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rowText: { flex: 1 },
  meta: { marginTop: Spacing.xs, fontVariant: ['tabular-nums'] },
  avatar: { width: 40, height: 40, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
});
