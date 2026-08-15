import { plainEntryRefs } from '../../src/components/journal/insightRefs';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { useTheme } from '../../src/theme/ThemeContext';
import { ContentMenu } from '../../src/components/ContentMenu';
import { insightFields } from '../../src/services/contentActions';
import { HitTarget } from '../../src/design-tokens/spacing';

export default function InsightsTab() {
  // Tracks the peek region's height, so a transcribing strip cannot draw over the
  // first rows of this screen (GOO-368).
  const topOffset = useAppTopBarContentOffset();
  const router = useRouter();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const { insights, isLoading, error } = useJournalStore();

  return (
    <ScrollView contentContainerStyle={{ paddingTop: topOffset + 10, paddingBottom: 120 }} style={{ backgroundColor: colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>INSIGHTS</Text>
        {/* GOO-438: trailing '.' stays on `accent` — decorative punctuation on a
            heading whose meaning the ink-coloured words already carry (WCAG 1.4.3
            decoration exemption). Do not "re-fix" to accentText. */}
        <Text style={[type.display, { fontSize: 32, marginTop: 4 }]}>Quiet observations<Text style={{ color: colors.accent }}>.</Text></Text>
      </View>
      {error && insights.length > 0 && (
        <RefreshErrorBanner onRetry={() => { void useJournalStore.getState().initialize(); }} />
      )}
      {insights.length === 0 ? (
        <CollectionStateView
          isLoading={isLoading}
          error={error}
          emptyText="No insights yet. Keep journaling and patterns will surface here as your entries are analyzed."
          onRetry={() => { void useJournalStore.getState().initialize(); }}
        />
      ) : (
        insights.map((insight) => (
          <View key={insight.id} style={styles.card}>
            <View style={styles.cardMenu}>
              <ContentMenu
                fields={insightFields(insight)}
                shareHeading={insight.title}
                contentLabel="insight"
              />
            </View>
            <TouchableOpacity
              activeOpacity={0.74}
              onPress={() => router.push({ pathname: '/insight/[id]', params: { id: insight.id } })}
              accessibilityRole="button"
              accessibilityLabel={`Open insight: ${insight.title}`}
              style={styles.cardTap}
            >
              {/* GOO-438: eyebrow is informational text — the fallback ink is
                  accentText (accent is 1.98:1 on the light surface). A
                  server-supplied accentColor still overrides. */}
              <Text style={[type.sectionEyebrow, { color: insight.accentColor || colors.accentText, marginBottom: 4 }]}>{insight.type.toUpperCase()}</Text>
              <Text style={[type.title2, { fontSize: 20 }]}>{insight.title}</Text>
              <Text style={[type.subheadline, { marginTop: 6, color: colors.textSecondary }]}>{plainEntryRefs(insight.body, insight.evidence)}</Text>
              {/* GOO-438: link-like label (12px caption!) + its paired chevron are
                  informational — accentText, matching ink for both. */}
              <View style={styles.openRow}>
                <Text style={[type.caption, { color: colors.accentText }]}>Read insight</Text>
                <GoodPartsIcon name="chevronRight" size={13} color={colors.accentText} />
              </View>
            </TouchableOpacity>
          </View>
        ))
      )}
    </ScrollView>
  );
}
const makeStyles = (c: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  card: { marginHorizontal: 18, marginBottom: 12, padding: 18, borderRadius: 18, backgroundColor: c.surfaceCard, borderWidth: 0.5, borderColor: c.hairline },
  // Corner of the card, above the reflect action rather than inside it.
  cardMenu: { position: 'absolute', top: 4, right: 4, zIndex: 1 },
  // Reserves the menu's ACTUAL width. 32 was a guess and the trigger is a full
  // HitTarget (44), so a long title still ran under the last 12pt of the button.
  cardTap: { paddingRight: HitTarget },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
});
