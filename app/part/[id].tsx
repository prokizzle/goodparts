import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type RoleKey } from '../../src/design-tokens/colors';
import { FontFamilies, Tracking, Typography } from '../../src/design-tokens/typography';
import { HitTarget, Radius } from '../../src/design-tokens/spacing';
import { useTheme } from '../../src/theme/ThemeContext';
import { PartChip, SectionHead, SurfaceCard, PressableSurface } from '../../src/components/primitives';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { partRoleGlyph } from '../../src/components/partRoleGlyph';
import { partStanceLabel } from '../../src/components/partStanceLabel';
import { SuggestNameCard } from '../../src/components/part/SuggestNameCard';
import { useJournalStore, type FSPart } from '../../src/store/journalStore';
import { formatEntryDate } from '../../src/components/journal/journalEntrySelectors';
import { ContentMenu } from '../../src/components/ContentMenu';
import { ReflectButton } from '../../src/components/ReflectButton';
import { partSubject } from '../../src/data/reflectSubject';
import { partFields } from '../../src/services/contentActions';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';

type Appearance = {
  entryId: string;
  quote: string | null;
  sentiment: number | null;
  // Raw server value (GOO-377), not narrowed to the five-word vocabulary here —
  // partStanceLabel is the only thing that decides whether it can be shown.
  stance: string | null;
  createdAt: string | null;
};

// Max appearances loaded + rendered (passed to loadPartAppearances as the limit).
const APPEARANCE_CAP = 100;

export default function PartDetail() {
  const { colors, roles, type } = useTheme();
  const styles = makeStyles(colors, type);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const storePart = useJournalStore((s) => s.parts.find((p) => p.id === id));
  const loadPartAppearances = useJournalStore((s) => s.loadPartAppearances);
  const loadPart = useJournalStore((s) => s.loadPart);

  // Direct-fetch result, keyed by the id it was fetched for, so a stale fetch
  // can never be shown for a different part.
  const [resolved, setResolved] = useState<{ id: string; part: FSPart | null } | null>(null);
  const [appearances, setAppearances] = useState<Appearance[]>([]);

  // Drop this screen's own copy when the account changes. It stays mounted while
  // Settings and sign-in are pushed over it, and it falls back to this local copy exactly
  // when the store is empty — which is the state a switch leaves the store in (GOO-556).
  const accountUid = useJournalStore((s) => s.uid);
  useResetOnAccountChange(
    accountUid,
    useCallback(() => {
      setResolved(null);
    setAppearances([]);
    }, []),
  );
  const [loading, setLoading] = useState(false);

  const part = storePart ?? (resolved && resolved.id === id ? resolved.part : null);
  // We have a definitive answer when the part is cached, or a direct fetch for
  // THIS id has settled — only then may we show "not found" (never a flash, even
  // on cache miss or eviction).
  const partResolved = !!storePart || resolved?.id === id;

  // Parts tab caches only the top-N parts; fetch directly when this one (opened
  // from an entry chip, or evicted from the cache) isn't cached.
  useEffect(() => {
    if (!id || storePart || resolved?.id === id) return;
    let alive = true;
    loadPart(id)
      .then((p) => {
        if (alive) setResolved({ id, part: p });
      })
      .catch(() => {
        if (alive) setResolved({ id, part: null });
      });
    return () => {
      alive = false;
    };
  }, [id, storePart, resolved, loadPart]);

  // Appearances — cleared on id change so a previous part's quotes don't linger.
  useEffect(() => {
    setAppearances([]);
    if (!id) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    loadPartAppearances(id, APPEARANCE_CAP)
      .then((a) => {
        if (alive) setAppearances(a);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, loadPartAppearances]);

  if (!part) {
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
        {!partResolved ? (
          <View style={{ marginTop: 32, alignItems: 'flex-start' }}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : (
          <>
            <Text style={[type.title2, { marginTop: 24 }]}>Part not found</Text>
            <Text style={[type.subheadline, { marginTop: 6 }]}>
              It may still be loading, or it has been removed.
            </Text>
          </>
        )}
      </View>
    );
  }

  const role = (part.roleCategory || 'unknown').toLowerCase() as RoleKey;
  // GOO-437: themed role fallback, resolved at render time (the model no longer
  // bakes a light hex into part.color). hasOwn: the cast above lies for any
  // role_category outside the known five.
  const roleInfo = Object.hasOwn(roles, role) ? roles[role] : roles.unknown;
  const accent = part.color || roleInfo.color;
  const firstSeen = part.firstSeen ? formatEntryDate(part.firstSeen).date : null;
  const lastSeen = part.lastSeen ? formatEntryDate(part.lastSeen).date : null;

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
          accessibilityLabel="Go back to Parts"
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          <Text style={styles.backText}>Parts</Text>
        </TouchableOpacity>
        <ContentMenu fields={partFields(part)} shareHeading={part.name} contentLabel="part" />
      </View>

      <View style={styles.body}>
        <View style={styles.hero}>
          {/* Part names all start with "The"; show the role glyph, not a monogram. */}
          <View style={[styles.avatar, { backgroundColor: accent + '22' }]}>
            <GoodPartsIcon name={partRoleGlyph(role)} size={24} color={accent} />
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={type.title2}>{part.name}</Text>
            <View style={styles.chipRow}>
              <PartChip role={role} label={roleInfo.label} tone={accent} compact />
            </View>
          </View>
        </View>

        <SuggestNameCard partId={part.id} partName={part.name} entryCount={part.frequency} />

        {(part.summary || part.description) ? (
          <SurfaceCard style={styles.card}>
            {/* `||` (not `??`) so an empty-string summary falls through to description. */}
            <Text style={type.body}>{part.summary || part.description}</Text>
          </SurfaceCard>
        ) : null}

        {/* Sits after the part's own description and before the evidence list: the
            invitation follows reading who the part is, and does not interrupt it. */}
        <ReflectButton subject={partSubject(part)} style={styles.reflect} />

        <View style={styles.statsRow}>
          {part.frequency != null && (
            <View style={styles.stat}>
              <Text style={styles.statValue}>{part.frequency}</Text>
              <Text style={styles.statLabel}>entries</Text>
            </View>
          )}
          {firstSeen && (
            <View style={styles.stat}>
              <Text style={styles.statValue}>{firstSeen}</Text>
              <Text style={styles.statLabel}>first seen</Text>
            </View>
          )}
          {lastSeen && (
            <View style={styles.stat}>
              <Text style={styles.statValue}>{lastSeen}</Text>
              <Text style={styles.statLabel}>last seen</Text>
            </View>
          )}
        </View>

        <SectionHead title="Where it showed up" style={styles.section} />
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : appearances.length === 0 ? (
          <Text style={[type.subheadline, styles.empty]}>
            No quotes recorded for this part yet.
          </Text>
        ) : (
          <View style={styles.appearanceList}>
            {appearances.map((a, i) => {
              const dateLabel = a.createdAt ? formatEntryDate(new Date(a.createdAt)).date : null;
              // How the user was meeting this part in that entry, when we have it.
              // Null (historical row, unset, or a value outside the vocabulary) drops
              // the chip entirely — the row is then byte-for-byte what it was before
              // GOO-377, which is why this shipped as a per-appearance chip and not as
              // a section that would have stood empty for every part on day one.
              const stanceLabel = partStanceLabel(a.stance);
              const openLabel = `Open the entry from ${dateLabel ?? 'this appearance'}`;
              return (
                <PressableSurface
                  key={`${a.entryId}-${i}`}
                  elevated={false}
                  style={styles.appearance}
                  onPress={() => router.push({ pathname: '/entry/[id]', params: { id: a.entryId } })}
                  // The row is one accessibility element, so the chip's own text would
                  // never be announced; it goes in the row's label instead.
                  accessibilityLabel={
                    stanceLabel ? `${openLabel}. How you met this part: ${stanceLabel}.` : openLabel
                  }
                >
                  <View style={styles.appearanceMeta}>
                    <Text style={styles.appearanceDate}>{dateLabel ?? 'Entry'}</Text>
                    <GoodPartsIcon name="chevronRight" size={15} color={colors.textMuted} />
                  </View>
                  {a.quote ? <Text style={styles.quote}>{`“${a.quote}”`}</Text> : null}
                  {stanceLabel ? (
                    <View style={styles.stance}>
                      <Text style={styles.stanceText}>{stanceLabel}</Text>
                    </View>
                  ) : null}
                </PressableSurface>
              );
            })}
            {appearances.length >= APPEARANCE_CAP && (
              <Text style={[type.caption, styles.cap]}>
                Showing the {APPEARANCE_CAP} most recent.
              </Text>
            )}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors'], type: ReturnType<typeof useTheme>['type']) =>
  StyleSheet.create({
    notFound: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 18 },
    // Row, so the ContentMenu sits beside the back button rather than under it.
    // entry/[id].tsx was already a row; these two only ever held one child.
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingTop: 8,
      paddingBottom: 4,
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 6,
      paddingRight: 12,
      alignSelf: 'flex-start',
      minHeight: HitTarget,
      justifyContent: 'center',
    },
    backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
    body: { paddingHorizontal: 18 },
    hero: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 4 },
    avatar: { width: 52, height: 52, borderRadius: Radius.xl, alignItems: 'center', justifyContent: 'center' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    card: { padding: 16, marginTop: 18 },
    reflect: { marginTop: 18, alignSelf: 'flex-start' },
    statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 22, marginTop: 18 },
    stat: { gap: 2 },
    statValue: { ...type.title3 },
    statLabel: { ...type.caption, textTransform: 'uppercase', letterSpacing: Tracking.label },
    section: { paddingHorizontal: 0, paddingTop: 24, paddingBottom: 8 },
    loading: { paddingVertical: 12, alignItems: 'flex-start' },
    empty: { marginTop: 2 },
    appearanceList: { gap: 10 },
    appearance: { padding: 14, borderRadius: Radius.lg, minHeight: HitTarget, justifyContent: 'center' },
    appearanceMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    appearanceDate: { fontFamily: FontFamilies.sansBold, fontSize: 11.5, fontWeight: '700', color: colors.textMuted },
    cap: { textAlign: 'center', paddingTop: 4 },
    // One tone for all five stances. The vocabulary is roughly ordered, so a colour
    // ramp across it would read as a scale — and GOO-377 forbids anything that turns
    // the label back into a number. alignSelf keeps the pill the width of its word.
    stance: {
      alignSelf: 'flex-start',
      marginTop: 10,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: Radius.pill,
      backgroundColor: colors.surface,
    },
    stanceText: {
      fontFamily: Typography.captionBold.fontFamily,
      fontSize: 11.5,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    quote: {
      marginTop: 8,
      fontFamily: Typography.body.fontFamily,
      fontSize: 14,
      lineHeight: 20,
      fontStyle: 'italic',
      color: colors.textSecondary,
    },
  });
