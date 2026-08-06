import { useEffect, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type RoleKey } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { useTheme } from '../../src/theme/ThemeContext';
import { PartChip, SectionHead, SurfaceCard } from '../../src/components/primitives';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import * as Sentry from '@sentry/react-native';
import { useJournalStore } from '../../src/store/journalStore';
import { isRunningStatus } from '../../src/data/pipelineUtils';
import { formatEntryDate, statusBadge } from '../../src/components/journal/journalEntrySelectors';
import { ContentMenu } from '../../src/components/ContentMenu';
import { entryFields } from '../../src/services/contentActions';

type EntryPart = {
  partId: string;
  name: string;
  roleCategory: string;
  quote: string | null;
  sentiment: number | null;
};
type EntryPerson = { personId: string | null; name: string; context: string | null };

export default function EntryDetail() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const entry = useJournalStore((s) => s.entries.find((e) => e.id === id));
  const pipeline = useJournalStore((s) => (id ? s.pipelineStatuses[id] : undefined));
  const watchPipeline = useJournalStore((s) => s.watchPipeline);
  const loadEntryParts = useJournalStore((s) => s.loadEntryParts);
  const loadEntryPersons = useJournalStore((s) => s.loadEntryPersons);
  const retryEntry = useJournalStore((s) => s.retryEntry);

  const [parts, setParts] = useState<EntryPart[]>([]);
  const [persons, setPersons] = useState<EntryPerson[]>([]);
  const [partsLoading, setPartsLoading] = useState(false);

  // Prefer the live pipeline status (seeded by watchPipeline) over the possibly
  // stale entry.status, so the screen reacts the moment a stage completes.
  const liveStatus = pipeline?.status ?? entry?.status ?? 'unknown';
  const isEnriched = liveStatus === 'enriched';
  const isFailed = liveStatus === 'failed';
  // Only the known in-flight stages count as processing — 'unknown'/legacy
  // statuses are terminal and must not get stuck in the loading state.
  const isProcessing = !!entry && isRunningStatus(liveStatus);

  // Subscribe to live pipeline status only while a known stage is in flight.
  useEffect(() => {
    if (!id || !isProcessing) return;
    return watchPipeline(id);
  }, [id, isProcessing, watchPipeline]);

  // Per-entry parts + people, once analysis is complete. Clears on id change or
  // when the entry isn't enriched, so quick navigation can't leave stale data.
  useEffect(() => {
    if (!id || !isEnriched) {
      setParts([]);
      setPersons([]);
      setPartsLoading(false);
      return;
    }
    let alive = true;
    setPartsLoading(true);
    Promise.all([loadEntryParts(id), loadEntryPersons(id)])
      .then(([p, ppl]) => {
        if (alive) {
          setParts(p);
          setPersons(ppl);
        }
      })
      .finally(() => {
        if (alive) setPartsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, isEnriched, loadEntryParts, loadEntryPersons]);

  if (!entry) {
    return (
      <View style={[styles.notFound, { paddingTop: insets.top + 60 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>{'← Back'}</Text>
        </TouchableOpacity>
        <Text style={[Typography.title2, { marginTop: 24 }]}>Entry not found</Text>
        <Text style={[Typography.subheadline, { marginTop: 6 }]}>
          It may still be loading, or it has been removed.
        </Text>
      </View>
    );
  }

  const fmt = formatEntryDate(entry.createdAt);
  const badge = statusBadge(liveStatus);
  const analysis = entry.analysis;
  const mood = analysis?.mood?.primary;
  const themes = analysis?.themes ?? [];
  const fraction = pipeline?.fraction ?? 0;
  const errorMessage = entry.analysisError || pipeline?.errorMessage;

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 60 }}
      style={{ backgroundColor: colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>{'← Journal'}</Text>
        </TouchableOpacity>
        <View style={[styles.statusBadge, { backgroundColor: badge.color + '22' }]}>
          <Text style={[styles.statusBadgeText, { color: badge.color }]}>{badge.label}</Text>
        </View>
        {/* Renders nothing until there is something to copy — an entry still
            transcribing has no fields (GOO-366). */}
        <ContentMenu
          fields={entryFields(entry)}
          shareHeading={entry.title || fmt.date}
          contentLabel="entry"
        />
      </View>

      <View style={styles.body}>
        <Text style={Typography.title2}>{entry.title || fmt.date}</Text>
        <Text style={[Typography.subheadline, { marginTop: 2 }]}>
          {entry.title ? `${fmt.date} · ${fmt.time}` : fmt.time}
        </Text>

        {isProcessing && (
          <SurfaceCard style={styles.statusCard}>
            <Text style={Typography.headline}>{pipeline?.displayName ?? 'Tending to this entry…'}</Text>
            <Text style={[Typography.subheadline, { marginTop: 4 }]}>
              Still working through what came up.
            </Text>
            <View style={styles.track}>
              <View
                style={[styles.trackFill, { width: `${Math.round(fraction * 100)}%` }]}
              />
            </View>
          </SurfaceCard>
        )}

        {isFailed && (
          <SurfaceCard style={[styles.statusCard, styles.failedCard]}>
            <Text style={[Typography.headline, { color: colors.error }]}>This one needs you</Text>
            <Text style={[Typography.subheadline, { marginTop: 4 }]}>
              {errorMessage || 'Something went wrong while analyzing this entry.'}
            </Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                if (id)
                  void retryEntry(id).catch((e) =>
                    Sentry.captureException(e, { tags: { flow: 'entryRetry', entryId: id } }),
                  );
              }}
              accessibilityLabel="Retry analysis"
            >
              <GoodPartsIcon name="refresh" size={15} color={colors.white} />
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </SurfaceCard>
        )}

        {isEnriched && (mood || themes.length > 0) && (
          <>
            <SectionHead title="The feel" style={styles.section} />
            <View style={styles.chipWrap}>
              {mood && <PartChip label={mood} tone={colors.accentDeep} />}
              {themes.map((t) => (
                <PartChip key={t} label={t} tone={colors.secondary} />
              ))}
            </View>
          </>
        )}

        <SectionHead title="What you said" style={styles.section} />
        <SurfaceCard style={styles.card}>
          <Text style={Typography.journalBody}>{entry.transcript || '—'}</Text>
        </SurfaceCard>

        {isEnriched && analysis?.summary && (
          <>
            <SectionHead title="Reflection" style={styles.section} />
            <SurfaceCard style={styles.card}>
              <Text style={Typography.body}>{analysis.summary}</Text>
            </SurfaceCard>
          </>
        )}

        {isEnriched && (
          <>
            <SectionHead title="Parts that showed up" style={styles.section} />
            {partsLoading ? (
              <View style={styles.partsLoading}>
                <ActivityIndicator color={colors.textMuted} />
              </View>
            ) : parts.length === 0 ? (
              <Text style={[Typography.subheadline, styles.partsEmpty]}>
                No parts surfaced in this entry.
              </Text>
            ) : (
              <View style={styles.partList}>
                {parts.map((p, i) => (
                  <View key={`${p.partId}-${i}`} style={styles.partRow}>
                    <TouchableOpacity
                      activeOpacity={0.74}
                      onPress={() => router.push({ pathname: '/part/[id]', params: { id: p.partId } })}
                      accessibilityLabel={`Open the ${p.name} part`}
                      style={styles.partChipTouch}
                    >
                      <PartChip role={p.roleCategory as RoleKey} label={p.name} />
                    </TouchableOpacity>
                    {p.quote ? <Text style={styles.quote}>{`“${p.quote}”`}</Text> : null}
                  </View>
                ))}
              </View>
            )}
          </>
        )}

        {isEnriched && persons.length > 0 && (
          <>
            <SectionHead title="People & places" style={styles.section} />
            <View style={styles.partList}>
              {persons.map((person, i) => (
                <View key={person.personId ?? `${person.name}-${i}`} style={styles.personRow}>
                  <Text style={styles.personName}>{person.name}</Text>
                  {person.context ? (
                    <Text style={styles.personContext}>{person.context}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
  notFound: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 18 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 4,
  },
  backBtn: { paddingVertical: 6, paddingRight: 12 },
  backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 6 },
  statusBadgeText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  body: { paddingHorizontal: 18 },
  section: { paddingHorizontal: 0, paddingTop: 22, paddingBottom: 8 },
  card: { padding: 16 },
  statusCard: { padding: 16, marginTop: 16 },
  failedCard: { borderColor: colors.error + '55', borderWidth: 1 },
  track: {
    marginTop: 12,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  trackFill: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
  retryBtn: {
    marginTop: 14,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  retryText: { fontFamily: Typography.headline.fontFamily, fontSize: 14, color: colors.white },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  partsLoading: { paddingVertical: 12, alignItems: 'flex-start' },
  partsEmpty: { marginTop: 2 },
  partList: { gap: 12 },
  partRow: { gap: 6, alignItems: 'flex-start' },
  // partRow is full-width (stretched in partList), so capping the tap target at
  // 100% gives the chip a definite width to wrap a long part name against
  // instead of letting it overflow on one line.
  partChipTouch: { maxWidth: '100%' },
  quote: {
    fontFamily: Typography.body.fontFamily,
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
    color: colors.textSecondary,
    paddingLeft: 4,
  },
  personRow: { gap: 2 },
  personName: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textPrimary },
  personContext: { fontFamily: Typography.body.fontFamily, fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  });
