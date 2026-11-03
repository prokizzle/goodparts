import { useBackLabel } from '../../src/components/navigation/backLabel';
import { InsightPlayButton } from '../../src/components/journal/InsightPlayButton';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContentMenu } from '../../src/components/ContentMenu';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { ReflectButton } from '../../src/components/ReflectButton';
import { SelectableReflectText } from '../../src/components/SelectableReflectText';
import { evidenceCaption, evidenceLabel, evidenceSpan } from '../../src/components/journal/insightEvidenceSelectors';
import { currentInsight, insightDetailParagraphs } from '../../src/components/journal/insightDetailSelectors';
import { CITATION_SEPARATOR, entryRefLabel, splitCitations } from '../../src/components/journal/insightRefs';
import { InlineError, LOADING_REGION_A11Y, SectionHead, PressableSurface, Skeleton } from '../../src/components/primitives';
import { Typography } from '../../src/design-tokens/typography';
import { HitTarget, Radius, Spacing } from '../../src/design-tokens/spacing';
import { insightSubject } from '../../src/data/reflectSubject';
import { insightFields } from '../../src/services/contentActions';
import { useJournalStore, type FSInsight } from '../../src/store/journalStore';
import { useTheme } from '../../src/theme/ThemeContext';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { accountDataKey, useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';

export default function InsightDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  // goodparts-avw: names the tab Back returns to, or none; goodparts-qzz replaces it with the native header.
  const back = useBackLabel();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const storeInsight = useJournalStore((s) => s.insights.find((item) => item.id === id));
  const loadInsight = useJournalStore((s) => s.loadInsight);
  const markInsightRead = useJournalStore((s) => s.markInsightRead);
  const [resolved, setResolved] = useState<{ id: string; insight: FSInsight | null } | null>(
    storeInsight ? { id, insight: storeInsight } : null,
  );
  const insight = currentInsight(storeInsight, resolved, id);
  // A rejected fetch is not a missing insight: keep it apart from `resolved` (which means the
  // server answered) so a transient failure offers Retry instead of claiming it's gone.
  const [failedId, setFailedId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Drop this screen's own copy when the account changes. It stays mounted while
  // Settings and sign-in are pushed over it, and it falls back to this local copy exactly
  // when the store is empty — which is the state a switch leaves the store in (GOO-556).
  // Also when rows move into the account under the same uid, as a merge does (GOO-523).
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(
    accountKey,
    useCallback(() => {
      setResolved(null);
      setFailedId(null);
      // A fetch that was pending (resolved already null) or already failed would otherwise
      // leave every load dependency unchanged, so no request for the new account would start.
      setAttempt((n) => n + 1);
    }, []),
  );
  const isResolved = !!storeInsight || resolved?.id === id;
  const loadFailed = !isResolved && failedId === id;

  useEffect(() => {
    if (!insight) return;
    markInsightRead(insight.id);
  }, [insight, markInsightRead]);

  useEffect(() => {
    if (!id || storeInsight || resolved?.id === id) return;
    let alive = true;
    loadInsight(id)
      .then((value) => {
        if (!alive) return;
        setResolved({ id, insight: value });
        if (value) markInsightRead(id);
      })
      .catch(() => {
        // A failed fetch must settle, or the skeleton would stand forever — but as a
        // failure, not as "no longer available".
        if (alive) setFailedId(id);
      });
    return () => { alive = false; };
  }, [id, storeInsight, resolved, loadInsight, markInsightRead, attempt]);

  if (!insight) {
    return (
      <View style={[styles.missing, { paddingTop: insets.top + Spacing.xxl }]}>
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back">
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        {loadFailed ? (
          <InlineError
            message="Couldn’t load this insight. Check your connection."
            onRetry={() => {
              setFailedId(null);
              setAttempt((n) => n + 1);
            }}
            style={styles.loadError}
          />
        ) : !isResolved ? (
          <View {...LOADING_REGION_A11Y} style={styles.loader}>
            <Skeleton width="30%" height={12} />
            <Skeleton width="80%" height={28} />
            <Skeleton width="100%" />
            <Skeleton width="92%" />
            <Skeleton width="64%" />
          </View>
        ) : (
          <>
            <Text style={[type.title2, styles.missingTitle]}>Insight no longer available</Text>
            <Text style={[type.subheadline, styles.missingBody]}>Your current insights may have been refreshed since this one was opened.</Text>
            {/* GOO-438: link-like action labels are informational text — accentText
                (accent was 2.37:1 on the light background). One action: the
                current insights are where this one's replacement lives. */}
            <TouchableOpacity activeOpacity={ActiveOpacity} onPress={() => router.replace('/insights')} style={styles.currentButton} accessibilityRole="button">
              <Text style={[type.subheadline, { color: colors.accentText }]}>See current insights</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top, paddingBottom: Spacing.xxxl }} style={{ backgroundColor: colors.background }}>
      <View style={styles.header}>
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={back.accessibilityLabel}>
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          {back.label ? <Text style={styles.backText}>{back.label}</Text> : null}
        </TouchableOpacity>
        <ContentMenu fields={insightFields(insight)} shareHeading={insight.title} contentLabel="insight" />
      </View>
      <View style={styles.body}>
        {/* GOO-438: the eyebrow is informational — accentText. The server's
            accentColor is not used: it is a light-palette hex that ignores the
            theme and would add a second accent hue to the view. The trailing '.' on the
            title stays `accent`: decorative punctuation (WCAG 1.4.3 decoration
            exemption) — do not "re-fix" it. */}
        <Text style={[type.sectionEyebrow, { color: colors.accentText }]}>{insight.type.toUpperCase()}</Text>
        <Text style={[type.display, styles.title]}>{insight.title}<Text style={{ color: colors.accent }}>.</Text></Text>
        {/* GOO-456: summary leads (textPrimary), expanded copy follows — the
            model is told not to repeat the summary in the detail.
            GOO-455: entry-citation tokens render as tappable links labeled from
            the cited entry (title, else date); legacy "(entry N)" prose falls
            through as plain text. GOO-1010: each citation group reads as a
            parenthetical, "(Title A; Title B)" — the parentheses and separators
            are plain text, outside the underlined links. */}
        {insightDetailParagraphs(insight).map((paragraph, index) => {
          const paragraphStyle = [type.body, styles.detail, index === 0 && styles.summaryLead];
          const segments = splitCitations(paragraph);
          if (segments.length === 1 && segments[0].kind === 'text') {
            return (
              <SelectableReflectText
                key={index === 0 ? 'summary' : 'expanded'}
                text={segments[0].text}
                parent={{ kind: 'insight', id: insight.id }}
                style={paragraphStyle}
                accessibilityLabel={`Insight text, paragraph ${index + 1}. Select a phrase to reflect on it.`}
              />
            );
          }
          return (
            <Text key={index === 0 ? 'summary' : 'expanded'} style={paragraphStyle}>
              {segments.map((segment, si) => {
                if (segment.kind === 'text') return <Text key={si}>{segment.text}</Text>;
                return (
                  <Text key={si}>
                    {segment.wrap ? '(' : null}
                    {segment.ids.map((entryId, ri) => {
                      const label = entryRefLabel(entryId, insight.evidence);
                      return (
                        <Text key={entryId}>
                          {ri > 0 ? CITATION_SEPARATOR : null}
                          <Text
                            style={styles.citationLink}
                            accessibilityRole="link"
                            accessibilityLabel={`Open the entry: ${label}`}
                            onPress={() => router.push({ pathname: '/entry/[id]', params: { id: entryId } })}
                          >
                            {label}
                          </Text>
                        </Text>
                      );
                    })}
                    {segment.wrap ? ')' : null}
                  </Text>
                );
              })}
            </Text>
          );
        })}
        <InsightPlayButton insight={insight} />
        <ReflectButton subject={insightSubject(insight)} style={styles.reflect} />

        {insight.evidence.length > 0 ? (
          <View style={styles.section}>
            <SectionHead title="Entries behind this" style={styles.sectionHead} />
            {/* GOO-1007: the count and date span the pattern was drawn from. */}
            <Text style={[type.caption, styles.span, { color: colors.textMuted }]}>{evidenceSpan(insight.evidence)}</Text>
            <View style={styles.list}>
              {insight.evidence.map((entry) => (
                <PressableSurface key={entry.id} elevated={false} style={styles.row} onPress={() => router.push({ pathname: '/entry/[id]', params: { id: entry.id } })} accessibilityLabel={`Open the entry: ${evidenceLabel(entry)}`}>
                  <View style={styles.rowTop}>
                    <Text style={[type.subheadline, styles.rowTitle]} numberOfLines={2}>{evidenceLabel(entry)}</Text>
                    <GoodPartsIcon name="chevronRight" size={15} color={colors.textMuted} />
                  </View>
                  <Text style={[type.caption, styles.tabular, { color: colors.textMuted }]} numberOfLines={1}>{evidenceCaption(entry)}</Text>
                </PressableSurface>
              ))}
            </View>
          </View>
        ) : null}

        {insight.parts.length > 0 ? (
          <View style={styles.section}>
            <SectionHead title="Parts in this pattern" style={styles.sectionHead} />
            <View style={styles.list}>
              {insight.parts.map((part) => (
                <PressableSurface key={part.id} elevated={false} style={styles.partRow} onPress={() => router.push({ pathname: '/part/[id]', params: { id: part.id } })} accessibilityLabel={`Open part: ${part.name}`}>
                  <View style={styles.rowTitle}>
                    <Text style={[type.subheadline, { color: colors.textPrimary }]} numberOfLines={2}>{part.name}</Text>
                    <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={1}>{part.roleCategory}</Text>
                  </View>
                  <GoodPartsIcon name="chevronRight" size={15} color={colors.textMuted} />
                </PressableSurface>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  missing: { flex: 1, backgroundColor: colors.background, paddingHorizontal: Spacing.screenHorizontal },
  citationLink: { color: colors.accentText, textDecorationLine: 'underline' },
  loader: { marginTop: Spacing.xxxl, gap: Spacing.md },
  loadError: { marginTop: Spacing.xxxl },
  missingTitle: { marginTop: Spacing.xxl, color: colors.textPrimary },
  missingBody: { marginTop: Spacing.sm, color: colors.textSecondary },
  currentButton: { minHeight: HitTarget + Spacing.xs, justifyContent: 'center', alignSelf: 'flex-start', marginTop: Spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.screenHorizontal, paddingVertical: Spacing.sm },
  backButton: { minHeight: HitTarget + Spacing.xs, minWidth: HitTarget, flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, justifyContent: 'center', paddingRight: Spacing.md, alignSelf: 'flex-start' },
  backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
  body: { paddingHorizontal: Spacing.screenHorizontal, paddingTop: Spacing.sm },
  title: { marginTop: Spacing.xs, color: colors.textPrimary },
  detail: { marginTop: Spacing.lg, color: colors.textSecondary, lineHeight: 25 },
  // GOO-456: the summary paragraph leads — primary ink so the hierarchy reads
  // summary-then-context, not two equal grey blocks.
  summaryLead: { color: colors.textPrimary },
  reflect: { marginTop: Spacing.xl, alignSelf: 'flex-start' },
  section: { marginTop: Spacing.xxl },
  sectionHead: { paddingHorizontal: 0, paddingBottom: Spacing.sm },
  list: { gap: Spacing.sm },
  row: { padding: Spacing.lg, borderRadius: Radius.lg, minHeight: HitTarget + Spacing.xs },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md },
  rowTitle: { flex: 1, color: colors.textPrimary },
  tabular: { fontVariant: ['tabular-nums'] },
  span: { marginBottom: Spacing.sm, fontVariant: ['tabular-nums'] },
  partRow: { padding: Spacing.lg, borderRadius: Radius.lg, minHeight: HitTarget + Spacing.xs, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
