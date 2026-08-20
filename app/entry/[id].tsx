import { useEffect, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type RoleKey } from '../../src/design-tokens/colors';
import { HitTarget, hitSlopToReach, Radius } from '../../src/design-tokens/spacing';
import { transcriptDisclosure } from '../../src/components/journal/transcriptDisclosure';
import { FontFamilies, Typography } from '../../src/design-tokens/typography';
import { useTheme } from '../../src/theme/ThemeContext';
import { PartChip, SectionHead, SurfaceCard } from '../../src/components/primitives';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import * as Sentry from '@sentry/react-native';
import { useJournalStore } from '../../src/store/journalStore';
import { isRunningStatus, stageLabelForStatus } from '../../src/data/pipelineUtils';
import { formatEntryDate, statusBadge } from '../../src/components/journal/journalEntrySelectors';
import { ContentMenu } from '../../src/components/ContentMenu';
import { ReflectButton } from '../../src/components/ReflectButton';
import { entrySubject } from '../../src/data/reflectSubject';
import { entryFields } from '../../src/services/contentActions';
import { ActiveOpacity } from '../../src/design-tokens/interaction';

type EntryPart = {
  partId: string;
  name: string;
  roleCategory: string;
  quote: string | null;
  sentiment: number | null;
};
type EntryPerson = { personId: string | null; name: string; context: string | null };

export default function EntryDetail() {
  const { colors, type } = useTheme();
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
  // Per-entry, and reset on id change below: opening one long transcript must not leave
  // every subsequent entry expanded (GOO-380).
  const [transcriptExpanded, setTranscriptExpanded] = useState(false);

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

  // Collapse the transcript whenever the entry changes (GOO-380).
  //
  // Its own effect, keyed on `id` ALONE, for two reasons that pull in opposite directions.
  // Folding it into the parts effect below missed the early-return branch, so expanding a
  // long transcript and then opening a processing or failed entry left the new one expanded
  // — the exact leak the local state exists to prevent. And that effect also depends on
  // `isEnriched`, so it would fire when the pipeline finished while the user was reading,
  // collapsing a transcript they had just opened.
  useEffect(() => {
    setTranscriptExpanded(false);
  }, [id]);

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
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <Text style={[type.title2, { marginTop: 24 }]}>Entry not found</Text>
        <Text style={[type.subheadline, { marginTop: 6 }]}>
          It may still be loading, or it has been removed.
        </Text>
      </View>
    );
  }

  const fmt = formatEntryDate(entry.createdAt);
  // GOO-438: badge colour is a text duty, resolved through the active palette.
  const badge = statusBadge(colors, liveStatus);
  const analysis = entry.analysis;
  const mood = analysis?.mood?.primary;
  const themes = analysis?.themes ?? [];
  const fraction = pipeline?.fraction ?? 0;
  const errorMessage = entry.analysisError || pipeline?.errorMessage;
  // No `|| ''` — the signature takes null/undefined, which is the shape a still-transcribing
  // entry actually has. Coercing here would hide that from the type system.
  const disclosure = transcriptDisclosure(entry.transcript, transcriptExpanded);

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 60 }}
      style={{ backgroundColor: colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back to Journal"
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          <Text style={styles.backText}>Journal</Text>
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
        {/* GOO-449: the screen's PRIMARY level — title (28 serif) over the
            title2 it shared with everything else; largest-to-smallest on this
            screen moves from 1.69:1 to 2.15:1. */}
        <Text style={type.title}>{entry.title || fmt.date}</Text>
        <Text style={[type.subheadline, { marginTop: 2 }]}>
          {entry.title ? `${fmt.date} · ${fmt.time}` : fmt.time}
        </Text>

        {isProcessing && (
          <SurfaceCard style={styles.statusCard}>
            {/* Same copy the feed shows for this stage — one table, in
                ENTRY_STAGES (GOO-428). */}
            <Text style={type.headline}>
              {stageLabelForStatus(liveStatus) ?? 'Tending to this entry…'}
            </Text>
            <Text style={[type.subheadline, { marginTop: 4 }]}>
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
            <Text style={[type.headline, { color: colors.error }]}>This one needs you</Text>
            <Text style={[type.subheadline, { marginTop: 4 }]}>
              {errorMessage || 'Something went wrong while analyzing this entry.'}
            </Text>
            <TouchableOpacity activeOpacity={ActiveOpacity}
              style={styles.retryBtn}
              onPress={() => {
                if (id)
                  void retryEntry(id).catch((e) =>
                    Sentry.captureException(e, { tags: { flow: 'entryRetry', entryId: id } }),
                  );
              }}
              accessibilityRole="button"
              accessibilityLabel="Retry analysis"
            >
              {/* GOO-437: on-primary-fill ink — flips with the palette. */}
              <GoodPartsIcon name="refresh" size={15} color={colors.textOnPrimary} />
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </SurfaceCard>
        )}

        {isEnriched && (mood || themes.length > 0) && (
          <>
            <SectionHead title="The feel" style={styles.section} />
            <View style={styles.chipWrap}>
              {/* GOO-438: chip tone paints the chip's label text — accentDeep
                  measured 2.82:1 on the light surface, so the mood chip moves
                  to accentText. */}
              {mood && <PartChip label={mood} tone={colors.accentText} />}
              {themes.map((t) => (
                <PartChip key={t} label={t} tone={colors.secondary} />
              ))}
            </View>
          </>
        )}

        {isEnriched && analysis?.summary && (
          <>
            <SectionHead title="Reflection" style={styles.section} />
            <SurfaceCard style={styles.card}>
              <Text style={type.body}>{analysis.summary}</Text>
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
              <Text style={[type.subheadline, styles.partsEmpty]}>
                No parts surfaced in this entry.
              </Text>
            ) : (
              <View style={styles.partList}>
                {parts.map((p, i) => (
                  <View key={`${p.partId}-${i}`} style={styles.partRow}>
                    <TouchableOpacity
                      activeOpacity={0.74}
                      onPress={() => router.push({ pathname: '/part/[id]', params: { id: p.partId } })}
                      accessibilityRole="button"
                      accessibilityLabel={`Open the ${p.name} part`}
                      style={styles.partChipTouch}
                      hitSlop={PART_CHIP_SLOP}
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

        {/* Last, and collapsed (GOO-380). This used to sit third, above the reflection and
            the parts, so everything the app contributed was below an unbounded wall of the
            user's own words. The transcript stays reachable and unedited — it is the
            evidence the per-part quotes come from — it just stops being the headline. The
            two-line peek is deliberate: checking the transcriber heard a name correctly is
            a real job on this screen, and a bare "Show transcript" row hides it. */}
        <SectionHead title="What you said" style={styles.section} />
        <SurfaceCard style={styles.card}>
          <Text style={type.journalBody} numberOfLines={disclosure.numberOfLines}>
            {entry.transcript || '—'}
          </Text>
          {disclosure.collapsible && (
            <TouchableOpacity activeOpacity={ActiveOpacity}
              onPress={() => setTranscriptExpanded((v) => !v)}
              style={styles.transcriptToggle}
              accessibilityRole="button"
              accessibilityLabel={disclosure.accessibilityLabel}
              accessibilityState={{ expanded: transcriptExpanded }}
            >
              <Text style={styles.transcriptToggleText}>{disclosure.toggleLabel}</Text>
            </TouchableOpacity>
          )}
        </SurfaceCard>

        {/* Last on the screen, deliberately. GOO-380 moved the transcript to the bottom so
            the reply leads; putting the invitation above it would push the reply back down
            for the sake of an action nobody wants before they have read anything. Having
            read to the end is exactly when there is something more to say. */}
        {/* Only once the pipeline has finished. A still-processing entry has no summary
            and often no title, so the modal would open on a heading of "This entry" and a
            raw transcript fragment — inviting reflection on something the app has not
            finished reading itself. A failed entry has even less. */}
        {isEnriched && <ReflectButton subject={entrySubject(entry)} style={styles.reflect} />}
      </View>
    </ScrollView>
  );
}

// Width is content-driven but a chip (padding + dot + a short part name) is credibly
// >= 44, so it gets zero horizontal slop; only the 24pt visual height needs extending.
// Width floor 36, not HitTarget: part names are user-editable down to 1-2
// characters, and a 2-char chip measures ~35-42pt — narrower than the chrome
// suggests. 4pt/side of horizontal slop covers the short-name case.
const PART_CHIP_SLOP = hitSlopToReach(36, 24);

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
  backBtn: {
    paddingVertical: 6,
    paddingRight: 12,
    minHeight: HitTarget,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 6 },
  statusBadgeText: { fontFamily: FontFamilies.sansBold, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  body: { paddingHorizontal: 18 },
  reflect: { marginTop: 24, alignSelf: 'flex-start' },
  // GOO-449: grouping is SHOWN by spacing, not asserted by the heading — a
  // section separates from the previous group by 32 and binds to its own
  // content by 8 (4:1), against 8-12pt gaps within a group.
  section: { paddingHorizontal: 0, paddingTop: 32, paddingBottom: 8 },
  card: { padding: 16 },
  // Inside the transcript card rather than below it, so the control reads as belonging to
  // the text it reveals. The row carries the full HitTarget itself: RN hit rects are view
  // bounds + hitSlop only, so the 12pt marginTop is NOT tappable and must not be
  // subtracted from the minimum (GOO-439).
  transcriptToggle: { marginTop: 12, minHeight: HitTarget, justifyContent: 'center' },
  // GOO-438: link-like disclosure label — informational text; accentDeep was
  // 2.82:1 on the light surface, so it reads in accentText.
  transcriptToggleText: {
    fontFamily: FontFamilies.sansBold,
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.accentText,
  },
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
    minHeight: HitTarget,
    borderRadius: Radius.pill,
    backgroundColor: colors.primary,
  },
  // GOO-437: on-primary ink (white was 2.15:1 on the dark palette's sage primary).
  retryText: { fontFamily: Typography.headline.fontFamily, fontSize: 14, color: colors.textOnPrimary },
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
