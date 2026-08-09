import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useAppTopBarContentOffset } from '../../src/components/navigation/AppTopBarInsetContext';
import { evidenceLabel, evidenceCaption } from '../../src/components/journal/insightEvidenceSelectors';
import { addAppBreadcrumb } from '../../src/services/sentry';
import { Typography } from '../../src/design-tokens/typography';
import { useJournalStore } from '../../src/store/journalStore';
import { CollectionStateView, RefreshErrorBanner } from '../../src/components/primitives/CollectionStateView';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { insightSubject, reflectSubjectAccessibilityLabel } from '../../src/data/reflectSubject';
import { useRecording } from '../../src/components/recording/RecordingProvider';
import { useTheme } from '../../src/theme/ThemeContext';
import { ContentMenu } from '../../src/components/ContentMenu';
import { insightFields } from '../../src/services/contentActions';
import { HitTarget } from '../../src/design-tokens/spacing';

export default function InsightsTab() {
  // Tracks the peek region's height, so a transcribing strip cannot draw over the
  // first rows of this screen (GOO-368).
  const topOffset = useAppTopBarContentOffset();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { insights, isLoading, error, markInsightRead } = useJournalStore();
  // Tapping an insight opens a recording flow contextualized by it (GOO-317).
  const { openReflectRecord } = useRecording();

  return (
    <ScrollView contentContainerStyle={{ paddingTop: topOffset + 10, paddingBottom: 120 }} style={{ backgroundColor: colors.background }}>
      <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
        <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>INSIGHTS</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>Quiet observations<Text style={{ color: colors.accent }}>.</Text></Text>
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
          // The card is a plain View so the evidence rows below are their own tap
          // targets rather than touchables nested inside the reflect action.
          <View key={insight.id} style={styles.card}>
            {/* Sibling of the reflect action, not nested inside it — the card is a plain
                View precisely so its affordances stay separate tap targets. Absolutely
                positioned into the corner; the touchable below reserves room for it so a
                long title cannot run underneath. */}
            <View style={styles.cardMenu}>
              <ContentMenu
                fields={insightFields(insight)}
                shareHeading={insight.title}
                contentLabel="insight"
              />
            </View>
            <TouchableOpacity
              activeOpacity={0.74}
              onPress={() => {
                // Tapping to reflect is the strongest read signal there is — the user
                // engaged with the content, not just the tab.
                markInsightRead(insight.id);
                openReflectRecord(insightSubject(insight));
              }}
              accessibilityRole="button"
              accessibilityLabel={reflectSubjectAccessibilityLabel(insightSubject(insight))}
              style={styles.cardTap}
            >
              <Text style={[Typography.sectionEyebrow, { color: insight.accentColor || colors.accent, marginBottom: 4 }]}>{insight.type.toUpperCase()}</Text>
              <Text style={[Typography.title2, { fontSize: 20 }]}>{insight.title}</Text>
              <Text style={[Typography.subheadline, { marginTop: 6, color: colors.textSecondary }]}>{insight.body}</Text>
              <View style={styles.reflectRow}>
                <GoodPartsIcon name="micFill" size={13} color={colors.accent} />
                <Text style={[Typography.caption, { color: colors.accent }]}>Reflect on this</Text>
              </View>
            </TouchableOpacity>

            {/* Absent, not empty, when the model cited nothing — which is the norm for
                new users and for any synthesis with no older entries to draw on. */}
            {insight.evidence.length > 0 && (
              <View style={styles.evidence}>
                <Text style={[Typography.caption, { color: colors.textMuted }]}>WHERE THIS CAME FROM</Text>
                {insight.evidence.map((entry) => (
                  <TouchableOpacity
                    key={entry.id}
                    style={styles.evidenceRow}
                    activeOpacity={0.74}
                    onPress={() => {
                      // The signal that decides whether the push-based and pull-based
                      // recall surfaces are worth building (GOO-332).
                      addAppBreadcrumb('insight', 'Insight evidence tapped', {
                        insightType: insight.type,
                        evidenceCount: insight.evidence.length,
                      });
                      router.push({ pathname: '/entry/[id]', params: { id: entry.id } });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open the entry: ${evidenceLabel(entry)}`}
                  >
                    <Text style={[Typography.subheadline, { color: colors.textPrimary }]} numberOfLines={2}>
                      {evidenceLabel(entry)}
                    </Text>
                    {evidenceCaption(entry) ? (
                      <Text style={[Typography.caption, { color: colors.textMuted, marginTop: 2 }]}>
                        {evidenceCaption(entry)}
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                ))}
              </View>
            )}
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
  reflectRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  evidence: { marginTop: 14, paddingTop: 12, borderTopWidth: 0.5, borderTopColor: c.hairline, gap: 8 },
  // 44 is HitTarget — an evidence row is a real navigation target, not a caption.
  evidenceRow: { minHeight: 44, justifyContent: 'center' },
});
