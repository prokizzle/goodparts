import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { useIsFocused, useRouter } from 'expo-router';
import { useTabScrollToTop } from '../../src/components/navigation/useTabScrollToTop';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { partRoleGlyph, partRoleLabel } from '../../src/components/partRoleGlyph';
import { roleCategoryToColor } from '../../src/design-tokens/colors';
import { HitTarget, Radius, Spacing } from '../../src/design-tokens/spacing';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { useTheme } from '../../src/theme/ThemeContext';
import { entryCountLabel } from '../../src/utils/entryCount';

// Scroll clearance under the floating tab bar, shared by the tab screens' lists.
const TAB_BAR_CLEARANCE = 120;

export default function PartsTab() {
  // Tracks the peek region's height, so a transcribing strip cannot draw over the
  // first rows of this screen (GOO-368).
  const topOffset = useAppTopBarContentOffset();
  // A tap on this tab while it is in view scrolls it to the top (goodparts-avw).
  const scrollRef = useTabScrollToTop();
  const router = useRouter();
  // Only the tab in view speaks a load error (CollectionStateView).
  const isFocused = useIsFocused();
  const { colors, type } = useTheme();
  const { parts, isLoading, error } = useJournalStore();
  // A count is only a fact once a load has succeeded: "0 parts" over a failed or
  // in-flight load would read as an empty account.
  const countKnown = parts.length > 0 || (!isLoading && !error);
  const retry = () => { void useJournalStore.getState().initialize(); };
  return (
    <ScrollView ref={scrollRef} contentContainerStyle={{ paddingTop: topOffset + Spacing.sm, paddingBottom: TAB_BAR_CLEARANCE }} style={{ backgroundColor: colors.background }}>
      <View style={styles.header}>
        <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>PARTS</Text>
        {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation
            (WCAG 1.4.3 decoration exemption). Do not "re-fix" to accentText. */}
        <Text accessibilityRole="header" style={[type.display, styles.title]}>{countKnown ? `${parts.length} ${parts.length === 1 ? 'part' : 'parts'}` : 'Parts'}<Text style={{ color: colors.accent }}>.</Text></Text>
        <Text style={[type.subheadline, styles.subtitle, { color: colors.textSecondary }]}>Each carries something. Tap to explore.</Text>
        <TouchableOpacity activeOpacity={ActiveOpacity} style={styles.systemAction}
          accessibilityRole="button" accessibilityLabel="Explore connections in your system"
          onPress={() => router.push('/system')}>
          <Text style={[type.callout, { color: colors.accentText }]}>In your system</Text>
        </TouchableOpacity>
      </View>
      {error && parts.length > 0 && <RefreshErrorBanner onRetry={retry} focused={isFocused} />}
      {parts.length === 0 ? (
        <CollectionStateView
          focused={isFocused}
          isLoading={isLoading}
          error={error}
          emptyText="No parts yet. As you journal, the parts you mention will gather here."
          onRetry={retry}
          actionLabel="Record an entry"
          onAction={() => router.navigate('/journal')}
        />
      ) : (
        parts.map((p) => (
          <TouchableOpacity
            key={p.id}
            style={[styles.card, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}
            activeOpacity={ActiveOpacity}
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
              <View style={styles.rowText}>
                <Text numberOfLines={1} style={[type.title2, { fontSize: 20 }]}>{p.name}</Text>
                <Text numberOfLines={1} style={[type.caption, styles.meta, { color: colors.textMuted }]}>
                  {p.roleCategory}{p.frequency != null ? ` · ${entryCountLabel(p.frequency)}` : ''}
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
  header: { paddingHorizontal: Spacing.xxl, paddingBottom: Spacing.lg },
  title: { fontSize: 32, marginTop: Spacing.xs, fontVariant: ['tabular-nums'] },
  systemAction: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start', paddingVertical: Spacing.sm },
  subtitle: { marginTop: Spacing.xs },
  card: { marginHorizontal: Spacing.screenHorizontal, marginBottom: Spacing.md, padding: Spacing.cardPadding, borderRadius: Radius.lg, borderWidth: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rowText: { flex: 1 },
  meta: { marginTop: Spacing.xs, fontVariant: ['tabular-nums'] },
  avatar: { width: 48, height: 48, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
});
