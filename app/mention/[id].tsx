import { useEffect, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Typography } from '../../src/design-tokens/typography';
import { PartChip, SectionHead, SurfaceCard, PressableSurface } from '../../src/components/primitives';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { useJournalStore, type FSMention } from '../../src/store/journalStore';
import { formatEntryDate } from '../../src/components/journal/journalEntrySelectors';
import { useTheme } from '../../src/theme/ThemeContext';

type Appearance = { entryId: string; context: string | null; createdAt: string | null };

// Max appearances loaded + rendered (passed to loadMentionAppearances as the limit).
const APPEARANCE_CAP = 100;

export default function MentionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = makeStyles(colors);

  const storeMention = useJournalStore((s) => s.mentions.find((m) => m.id === id));
  const loadMention = useJournalStore((s) => s.loadMention);
  const loadMentionAppearances = useJournalStore((s) => s.loadMentionAppearances);

  // Direct-fetch result keyed by id, so a stale fetch can't show for another mention.
  const [resolved, setResolved] = useState<{ id: string; mention: FSMention | null } | null>(null);
  const [appearances, setAppearances] = useState<Appearance[]>([]);
  const [loading, setLoading] = useState(false);

  const mention = storeMention ?? (resolved && resolved.id === id ? resolved.mention : null);
  const mentionResolved = !!storeMention || resolved?.id === id;

  // Mentions tab caches only the top-N; fetch directly when this one isn't cached.
  useEffect(() => {
    if (!id || storeMention || resolved?.id === id) return;
    let alive = true;
    loadMention(id)
      .then((m) => {
        if (alive) setResolved({ id, mention: m });
      })
      .catch(() => {
        if (alive) setResolved({ id, mention: null });
      });
    return () => {
      alive = false;
    };
  }, [id, storeMention, resolved, loadMention]);

  // Appearances — cleared on id change so a previous mention's entries don't linger.
  useEffect(() => {
    setAppearances([]);
    if (!id) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    loadMentionAppearances(id, APPEARANCE_CAP)
      .then((a) => {
        if (alive) setAppearances(a);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, loadMentionAppearances]);

  if (!mention) {
    return (
      <View style={[styles.notFound, { paddingTop: insets.top + 60 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>{'← Back'}</Text>
        </TouchableOpacity>
        {!mentionResolved ? (
          <View style={{ marginTop: 32, alignItems: 'flex-start' }}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : (
          <>
            <Text style={[Typography.title2, { marginTop: 24 }]}>Mention not found</Text>
            <Text style={[Typography.subheadline, { marginTop: 6 }]}>
              It may still be loading, or it has been removed.
            </Text>
          </>
        )}
      </View>
    );
  }

  const firstSeen = mention.firstMentioned ? formatEntryDate(mention.firstMentioned).date : null;
  const lastSeen = mention.lastMentioned ? formatEntryDate(mention.lastMentioned).date : null;

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 60 }}
      style={{ backgroundColor: colors.background }}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>{'← Mentions'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        <View style={styles.hero}>
          <View style={styles.avatar}>
            <Text style={[Typography.title2, { color: colors.accent, fontSize: 22 }]}>
              {(mention.name || mention.canonicalName || '?')[0].toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={Typography.title2}>{mention.name || mention.canonicalName}</Text>
            <View style={styles.chipRow}>
              <PartChip label={mention.type} tone={colors.accent} compact />
            </View>
          </View>
        </View>

        {mention.summary ? (
          <SurfaceCard style={styles.card}>
            <Text style={Typography.body}>{mention.summary}</Text>
          </SurfaceCard>
        ) : null}

        <View style={styles.statsRow}>
          {mention.frequency != null && (
            <View style={styles.stat}>
              <Text style={styles.statValue}>{mention.frequency}</Text>
              <Text style={styles.statLabel}>entries</Text>
            </View>
          )}
          {firstSeen && (
            <View style={styles.stat}>
              <Text style={styles.statValue}>{firstSeen}</Text>
              <Text style={styles.statLabel}>first mention</Text>
            </View>
          )}
          {lastSeen && (
            <View style={styles.stat}>
              <Text style={styles.statValue}>{lastSeen}</Text>
              <Text style={styles.statLabel}>last mention</Text>
            </View>
          )}
        </View>

        <SectionHead title="Where they came up" style={styles.section} />
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : appearances.length === 0 ? (
          <Text style={[Typography.subheadline, styles.empty]}>No entries recorded for this mention yet.</Text>
        ) : (
          <View style={styles.appearanceList}>
            {appearances.map((a, i) => {
              const dateLabel = a.createdAt ? formatEntryDate(new Date(a.createdAt)).date : null;
              return (
                <PressableSurface
                  key={`${a.entryId}-${i}`}
                  elevated={false}
                  style={styles.appearance}
                  onPress={() => router.push({ pathname: '/entry/[id]', params: { id: a.entryId } })}
                  accessibilityLabel={`Open the entry from ${dateLabel ?? 'this mention'}`}
                >
                  <View style={styles.appearanceMeta}>
                    <Text style={styles.appearanceDate}>{dateLabel ?? 'Entry'}</Text>
                    <GoodPartsIcon name="chevronRight" size={15} color={colors.textMuted} />
                  </View>
                  {a.context ? <Text style={styles.context}>{a.context}</Text> : null}
                </PressableSurface>
              );
            })}
            {appearances.length >= APPEARANCE_CAP && (
              <Text style={[Typography.caption, styles.cap]}>Showing the {APPEARANCE_CAP} most recent.</Text>
            )}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    notFound: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 18 },
    header: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 4 },
    backBtn: { paddingVertical: 6, paddingRight: 12, alignSelf: 'flex-start' },
    backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
    body: { paddingHorizontal: 18 },
    hero: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 4 },
    avatar: {
      width: 52,
      height: 52,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent + '22',
    },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    card: { padding: 16, marginTop: 18 },
    statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 22, marginTop: 18 },
    stat: { gap: 2 },
    statValue: { fontFamily: Typography.title2.fontFamily, fontSize: 18, color: colors.textPrimary },
    statLabel: { ...Typography.caption, textTransform: 'uppercase', letterSpacing: 0.5 },
    section: { paddingHorizontal: 0, paddingTop: 24, paddingBottom: 8 },
    loading: { paddingVertical: 12, alignItems: 'flex-start' },
    empty: { marginTop: 2 },
    appearanceList: { gap: 10 },
    appearance: { padding: 14, borderRadius: 14 },
    appearanceMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    appearanceDate: { fontSize: 11.5, fontWeight: '700', color: colors.textMuted },
    context: {
      marginTop: 8,
      fontFamily: Typography.body.fontFamily,
      fontSize: 14,
      lineHeight: 20,
      color: colors.textSecondary,
    },
    cap: { textAlign: 'center', paddingTop: 4 },
  });
