import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type RoleKey } from '../../src/design-tokens/colors';
import { FontFamilies, Typography } from '../../src/design-tokens/typography';
import { HitTarget, Radius, Spacing } from '../../src/design-tokens/spacing';
import { useTheme } from '../../src/theme/ThemeContext';
import {
  InlineError,
  PartChip,
  SectionHead,
  SkeletonCards,
  SkeletonRows,
  SurfaceCard,
  PressableSurface,
} from '../../src/components/primitives';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { partRoleGlyph } from '../../src/components/partRoleGlyph';
import { partStanceLabel } from '../../src/components/partStanceLabel';
import { SuggestNameCard } from '../../src/components/part/SuggestNameCard';
import { DepthConsentRow } from '../../src/components/part/DepthConsentRow';
import { useJournalStore, type FSPart } from '../../src/store/journalStore';
import { formatEntryDate } from '../../src/components/journal/journalEntrySelectors';
import { ContentMenu } from '../../src/components/ContentMenu';
import { ReflectButton } from '../../src/components/ReflectButton';
import { VisitButton } from '../../src/components/visit/VisitButton';
import { SystemRelationships } from '../../src/components/system/SystemRelationships';
import { RecentVisits } from '../../src/components/visit/RecentVisits';
import { LetterButton } from '../../src/components/letter/LetterButton';
import { RecentLetters } from '../../src/components/letter/RecentLetters';
import { isSelfName } from '../../src/services/unsentLetterAddressee';
import { partSubject } from '../../src/data/reflectSubject';
import { partFields } from '../../src/services/contentActions';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { accountDataKey, useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import { useKeyedLoad } from '../../src/hooks/useKeyedLoad';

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
  // `failed` keeps a rejected fetch apart from "not found", so an outage offers Retry.
  const [resolved, setResolved] = useState<{ id: string; part: FSPart | null; failed?: boolean } | null>(null);
  // Bumped on an account switch: when a direct fetch is pending, `resolved` is already null,
  // so clearing it alone would not restart the fetch for the new account.
  const [directAttempt, setDirectAttempt] = useState(0);
  // Appearances are keyed by id, so a previous part's quotes can never show for
  // this one, and a failed load is an error rather than "No quotes".
  const loadAppearances = useCallback(
    (partId: string): Promise<Appearance[]> => loadPartAppearances(partId, APPEARANCE_CAP),
    [loadPartAppearances],
  );
  const appearanceLoad = useKeyedLoad(id, loadAppearances);
  const retryAppearances = appearanceLoad.retry;

  // Drop this screen's own copy when the account changes. It stays mounted while
  // Settings and sign-in are pushed over it, and it falls back to this local copy exactly
  // when the store is empty — which is the state a switch leaves the store in (GOO-556).
  // Also when rows move into the account under the same uid, as a merge does (GOO-523).
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(
    accountKey,
    useCallback(() => {
      setResolved(null);
      setDirectAttempt((n) => n + 1);
      // Reloads for the new account rather than leaving the previous one's quotes.
      retryAppearances();
    }, [retryAppearances]),
  );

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
        if (alive) setResolved({ id, part: null, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [id, storePart, resolved, loadPart, directAttempt]);

  if (!part) {
    return (
      <View style={[styles.notFound, { paddingTop: insets.top + Spacing.xxxl }]}>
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
          <View style={styles.notFoundLoading}>
            <SkeletonRows count={1} />
            <SkeletonCards count={1} />
          </View>
        ) : resolved?.failed ? (
          // Clearing `resolved` re-runs the direct fetch above.
          <InlineError
            message="Couldn’t load this part."
            onRetry={() => setResolved(null)}
            style={styles.notFoundTitle}
          />
        ) : (
          <>
            <Text style={[type.title2, styles.notFoundTitle]}>Part not found</Text>
            <Text style={[type.subheadline, styles.notFoundBody]}>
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
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: Spacing.xxxl }}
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
          <View style={styles.heroText}>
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
            invitations follow reading who the part is, and do not interrupt it. The Visit is
            a neutral pill, so Reflect keeps the view's one accent (GOO-609). */}
        <View style={styles.invitations}>
          <ReflectButton subject={partSubject(part)} />
          <VisitButton partId={part.id} partName={part.name} roleCategory={part.roleCategory} />
          {/* An unsent letter to this part (GOO-787), a neutral pill beside the Visit. Never on a
              part named Self: Self is not a part (decision 017), and the letter door refuses it. */}
          {isSelfName(part.name) ? null : <LetterButton kind="part" partId={part.id} name={part.name} />}
        </View>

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

        {/* Rows only, and nothing at all until there is a Visit: no count joins the stats. */}
        <RecentVisits partId={part.id} />
        {/* Letters to or from this part (GOO-787): rows only, and no count joins the stats. */}
        <RecentLetters partId={part.id} />

        <SystemRelationships partId={part.id} />

        <SectionHead title="Where it showed up" style={styles.section} />
        {appearanceLoad.view.status === 'loading' ? (
          <SkeletonCards count={3} lines={2} style={styles.loading} />
        ) : appearanceLoad.view.status === 'error' ? (
          <InlineError message="Couldn’t load where this part showed up." onRetry={appearanceLoad.retry} />
        ) : appearanceLoad.view.value.length === 0 ? (
          <View style={styles.empty}>
            <Text style={type.subheadline}>No quotes recorded for this part yet.</Text>
            <TouchableOpacity
              activeOpacity={ActiveOpacity}
              onPress={() => router.replace('/journal')}
              style={styles.emptyAction}
              accessibilityRole="button"
            >
              <Text style={[styles.emptyActionText, { color: colors.accentText }]}>Back to journal</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.appearanceList}>
            {appearanceLoad.view.value.map((a, i) => {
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
                  {a.quote ? <Text style={styles.quote} numberOfLines={3}>{`“${a.quote}”`}</Text> : null}
                  {stanceLabel ? (
                    <View style={styles.stance}>
                      <Text style={styles.stanceText}>{stanceLabel}</Text>
                    </View>
                  ) : null}
                </PressableSurface>
              );
            })}
            {appearanceLoad.view.value.length >= APPEARANCE_CAP && (
              <Text style={[type.caption, styles.cap]}>
                Showing the {APPEARANCE_CAP} most recent.
              </Text>
            )}
          </View>
        )}

        {/* Go-deeper consent (GOO-745), a checkbox row at the bottom (GOO-978, the owner's call
            2026-10-07); hidden whenever DEPTH_CONSENT_COPY_REVIEWED is false (GOO-711). */}
        <DepthConsentRow partId={part.id} />
      </View>
    </ScrollView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors'], type: ReturnType<typeof useTheme>['type']) =>
  StyleSheet.create({
    notFound: { flex: 1, backgroundColor: colors.background, paddingHorizontal: Spacing.screenHorizontal },
    notFoundLoading: { marginTop: Spacing.xxxl, gap: Spacing.lg },
    notFoundTitle: { marginTop: Spacing.xxl },
    notFoundBody: { marginTop: Spacing.sm },
    // Row, so the ContentMenu sits beside the back button rather than under it.
    // entry/[id].tsx was already a row; these two only ever held one child.
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.screenHorizontal,
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.xs,
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      paddingVertical: Spacing.xs,
      paddingRight: Spacing.md,
      alignSelf: 'flex-start',
      minHeight: HitTarget,
      justifyContent: 'center',
    },
    backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
    body: { paddingHorizontal: Spacing.screenHorizontal },
    hero: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingTop: Spacing.xs },
    heroText: { flex: 1, gap: Spacing.xs },
    avatar: { width: 52, height: 52, borderRadius: Radius.xl, alignItems: 'center', justifyContent: 'center' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    card: { padding: Spacing.cardPadding, marginTop: Spacing.lg },
    invitations: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.lg },
    statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xl, marginTop: Spacing.lg },
    stat: { gap: 2 },
    // Counts and dates: tabular so the three stats sit on even digit widths.
    statValue: { ...type.title3, fontVariant: ['tabular-nums'] },
    statLabel: { ...type.captionLabel },
    section: { paddingHorizontal: 0, paddingTop: Spacing.xxl, paddingBottom: Spacing.sm },
    loading: { paddingVertical: Spacing.xs },
    empty: { marginTop: Spacing.xs, alignItems: 'flex-start' },
    emptyAction: { minHeight: HitTarget, justifyContent: 'center' },
    emptyActionText: { fontFamily: Typography.headline.fontFamily, fontSize: 14 },
    appearanceList: { gap: Spacing.sm },
    appearance: { padding: Spacing.md, borderRadius: Radius.lg, minHeight: HitTarget, justifyContent: 'center' },
    appearanceMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    appearanceDate: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    cap: { textAlign: 'center', paddingTop: Spacing.xs },
    // One tone for all five stances. The vocabulary is roughly ordered, so a colour
    // ramp across it would read as a scale — and GOO-377 forbids anything that turns
    // the label back into a number. alignSelf keeps the pill the width of its word.
    stance: {
      alignSelf: 'flex-start',
      marginTop: Spacing.sm,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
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
      marginTop: Spacing.sm,
      fontFamily: Typography.body.fontFamily,
      fontSize: 14,
      lineHeight: 20,
      fontStyle: 'italic',
      color: colors.textSecondary,
    },
  });
