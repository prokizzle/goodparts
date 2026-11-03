import { plainEntryRefs } from '../../src/components/journal/insightRefs';
import { evidenceSpan } from '../../src/components/journal/insightEvidenceSelectors';
import { insightEmptyCopy, insightProgress } from '../../src/components/journal/insightProgress';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { useTabScrollToTop } from '../../src/components/navigation/useTabScrollToTop';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { useTheme } from '../../src/theme/ThemeContext';
import { ContentMenu } from '../../src/components/ContentMenu';
import { insightFields } from '../../src/services/contentActions';
import { HitTarget, Radius, Spacing } from '../../src/design-tokens/spacing';
import { ZIndex } from '../../src/design-tokens/zIndex';
import { ActiveOpacity } from '../../src/design-tokens/interaction';

// Scroll clearance under the floating tab bar, shared by the tab screens' lists.
const TAB_BAR_CLEARANCE = 120;

export default function InsightsTab() {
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
  const { insights, entries, hasMoreEntries, isLoading, error } = useJournalStore();
  // GOO-1007: below the worker's cold-start bar no insight can exist yet, so the empty state says
  // how far along the account is rather than implying insights are on their way.
  const empty = insightEmptyCopy(insightProgress(entries, hasMoreEntries));
  const retry = () => { void useJournalStore.getState().initialize(); };

  return (
    <ScrollView ref={scrollRef} contentContainerStyle={{ paddingTop: topOffset + Spacing.sm, paddingBottom: TAB_BAR_CLEARANCE }} style={{ backgroundColor: colors.background }}>
      <View style={styles.header}>
        <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>INSIGHTS</Text>
        {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation on a
            heading whose meaning the ink-coloured words already carry (WCAG 1.4.3
            decoration exemption). Do not "re-fix" to accentText. */}
        <Text accessibilityRole="header" style={[type.display, styles.title]}>Quiet observations<Text style={{ color: colors.accent }}>.</Text></Text>
      </View>
      {error && insights.length > 0 && <RefreshErrorBanner onRetry={retry} focused={isFocused} />}
      {insights.length === 0 ? (
        <CollectionStateView
          focused={isFocused}
          isLoading={isLoading}
          error={error}
          emptyText={empty.text}
          detailText={empty.detail}
          onRetry={retry}
          actionLabel="Record an entry"
          onAction={() => router.navigate('/journal')}
        />
      ) : (
        insights.map((insight) => {
          // GOO-1007: how much the insight rests on, before it is opened; read in the card's label too.
          const span = evidenceSpan(insight.evidence); // '' when nothing is cited
          return (
            <View key={insight.id} style={styles.card}>
              <View style={styles.cardMenu}>
                <ContentMenu
                  fields={insightFields(insight)}
                  shareHeading={insight.title}
                  contentLabel="insight"
                />
              </View>
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                onPress={() => router.push({ pathname: '/insight/[id]', params: { id: insight.id } })}
                accessibilityRole="button"
                accessibilityLabel={span ? `Open insight: ${insight.title}. ${span}` : `Open insight: ${insight.title}`}
                style={styles.cardTap}
              >
                {/* GOO-438: eyebrow is informational text — accentText (accent is
                    1.98:1 on the light surface). The server-supplied accentColor is
                    deliberately NOT used: one theme accent per view, and a server hex
                    has no dark-mode pairing or contrast guarantee. */}
                <Text style={[type.sectionEyebrow, styles.eyebrow, { color: colors.accentText }]}>{insight.type.toUpperCase()}</Text>
                <Text numberOfLines={2} style={[type.title2, { fontSize: 20 }]}>{insight.title}</Text>
                <Text numberOfLines={4} style={[type.subheadline, styles.body, { color: colors.textSecondary }]}>{plainEntryRefs(insight.body, insight.evidence)}</Text>
                {span ? (
                  <Text numberOfLines={2} style={[type.caption, styles.span, { color: colors.textMuted }]}>{span}</Text>
                ) : null}
                {/* GOO-438: link-like label (12px caption!) + its paired chevron are
                    informational — accentText, matching ink for both. */}
                <View style={styles.openRow}>
                  <Text style={[type.caption, { color: colors.accentText }]}>Read insight</Text>
                  <GoodPartsIcon name="chevronRight" size={13} color={colors.accentText} />
                </View>
              </TouchableOpacity>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}
const makeStyles = (c: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  header: { paddingHorizontal: Spacing.xxl, paddingBottom: Spacing.lg },
  title: { fontSize: 32, marginTop: Spacing.xs },
  card: { marginHorizontal: Spacing.screenHorizontal, marginBottom: Spacing.md, padding: Spacing.cardPadding, borderRadius: Radius.xl, backgroundColor: c.surfaceCard, borderWidth: 0.5, borderColor: c.hairline },
  // Corner of the card, above the reflect action rather than inside it.
  cardMenu: { position: 'absolute', top: Spacing.xs, right: Spacing.xs, zIndex: ZIndex.raised },
  // Reserves the menu's ACTUAL width. 32 was a guess and the trigger is a full
  // HitTarget (44), so a long title still ran under the last 12pt of the button.
  cardTap: { paddingRight: HitTarget },
  eyebrow: { marginBottom: Spacing.xs },
  body: { marginTop: Spacing.sm },
  span: { marginTop: Spacing.sm, fontVariant: ['tabular-nums'] },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: Spacing.md },
});
