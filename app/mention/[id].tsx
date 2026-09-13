import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, TextInput, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontFamilies, Tracking, Typography } from '../../src/design-tokens/typography';
import { HitTarget, Radius, hitSlopToReach } from '../../src/design-tokens/spacing';
import { PartChip, SectionHead, SurfaceCard, PressableSurface } from '../../src/components/primitives';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { partRoleGlyph } from '../../src/components/partRoleGlyph';
import { mentionTypeGlyph } from '../../src/components/mentionTypeGlyph';
import { mentionSubtypeLabel, valenceLabel } from '../../src/components/mention/mentionLabel';
import { RelationshipPicker } from '../../src/components/mention/RelationshipPicker';
import { isRenameDirty, planRename } from '../../src/components/mention/mentionRename';
import { roleCategoryToColor } from '../../src/design-tokens/colors';
import { useJournalStore, type FSMention } from '../../src/store/journalStore';
import { formatEntryDate } from '../../src/components/journal/journalEntrySelectors';
import { useTheme } from '../../src/theme/ThemeContext';
import type { RelatedPart } from '../../src/supabase/journal';
import { ContentMenu } from '../../src/components/ContentMenu';
import { ReflectButton } from '../../src/components/ReflectButton';
import { mentionSubject } from '../../src/data/reflectSubject';
import { mentionFields } from '../../src/services/contentActions';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import { captureSession } from '../../src/store/sessionScope';

type Appearance = { entryId: string; context: string | null; createdAt: string | null };

// Max appearances loaded + rendered (passed to loadMentionAppearances as the limit).
const APPEARANCE_CAP = 100;

// The chip tone gets a 2-char alpha suffix appended (`tone + '22'`), so it must be a
// 6-digit #RRGGBB hex — then #RRGGBBAA is valid. Anything else falls back to the role
// color (a shorthand #RGB or an already-aliased #RRGGBBAA would produce garbage).
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

// GOO-439: measured visuals of the rename-row text actions (14pt text ≈ 18pt tall).
const CANCEL_SLOP = hitSlopToReach(46, 18);
const SAVE_SLOP = hitSlopToReach(32, 18);
// 'Rename' is already wider than the floor, so only its text height needs slop.
const RENAME_SLOP = hitSlopToReach(HitTarget, 18);

export default function MentionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);

  const storeMention = useJournalStore((s) => s.mentions.find((m) => m.id === id));
  const loadMention = useJournalStore((s) => s.loadMention);
  const loadMentionAppearances = useJournalStore((s) => s.loadMentionAppearances);
  const loadRelatedParts = useJournalStore((s) => s.loadRelatedParts);
  const renamePerson = useJournalStore((s) => s.renamePerson);
  const mergePersons = useJournalStore((s) => s.mergePersons);
  const mentions = useJournalStore((s) => s.mentions);

  // Direct-fetch result keyed by id, so a stale fetch can't show for another mention.
  const [resolved, setResolved] = useState<{ id: string; mention: FSMention | null } | null>(null);
  const [appearances, setAppearances] = useState<Appearance[]>([]);
  const [relatedParts, setRelatedParts] = useState<RelatedPart[]>([]);

  // Drop this screen's own copy when the account changes. It stays mounted while
  // Settings and sign-in are pushed over it, and it falls back to this local copy exactly
  // when the store is empty — which is the state a switch leaves the store in (GOO-556).
  const accountUid = useJournalStore((s) => s.uid);
  useResetOnAccountChange(
    accountUid,
    useCallback(() => {
      setResolved(null);
    setAppearances([]);
    setRelatedParts([]);
    }, []),
  );
  const [loading, setLoading] = useState(false);
  // Rename is opt-in rather than an always-live field: this screen is mostly read-only,
  // and a bare TextInput on the title invites edits nobody meant to make.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [pickingRelationship, setPickingRelationship] = useState(false);
  // The rename RPC can still be in flight when the user swipes back, and setState on an
  // unmounted screen is a React warning plus a leak. Guarded rather than cancelled because
  // the request itself should still complete — the rename is wanted either way.
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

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

  // Related parts (parts co-occurring in this person's entries, GOO-307). Cleared on
  // id change so a previous mention's parts don't linger.
  useEffect(() => {
    setRelatedParts([]);
    if (!id) return;
    let alive = true;
    loadRelatedParts(id)
      .then((r) => {
        if (alive) setRelatedParts(r);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, loadRelatedParts]);

  if (!mention) {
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
        {!mentionResolved ? (
          <View style={{ marginTop: 32, alignItems: 'flex-start' }}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : (
          <>
            <Text style={[type.title2, { marginTop: 24 }]}>Mention not found</Text>
            <Text style={[type.subheadline, { marginTop: 6 }]}>
              It may still be loading, or it has been removed.
            </Text>
          </>
        )}
      </View>
    );
  }

  const firstSeen = mention.firstMentioned ? formatEntryDate(mention.firstMentioned).date : null;
  const lastSeen = mention.lastMentioned ? formatEntryDate(mention.lastMentioned).date : null;
  const kindGlyph = mentionTypeGlyph(mention.type);

  const trimmedDraft = draft.trim();
  const renameDirty = isRenameDirty(draft, mention);

  // The decision logic lives in mentionRename.ts so it is testable without mounting this
  // screen; what stays here is the glue it cannot own — the Alert, the navigation, setState.
  const onRename = async () => {
    if (!renameDirty || busy) return;
    setBusy(true);
    // `mounted` tracks unmount, not the account, and this screen stays mounted across a switch.
    // Without the scope, a rename that resolves after switching writes the previous account's
    // mention back into `resolved` — right after useResetOnAccountChange cleared it (GOO-556).
    const session = captureSession(() => useJournalStore.getState().sessionIdentity());
    try {
      const plan = planRename(await renamePerson(mention.id, trimmedDraft), trimmedDraft, mentions);
      if (!mounted.current || !session.isCurrent()) return;

      if (plan.action === 'applied') {
        setEditing(false);
        // loadAll() refreshed the store copy; the direct-fetch copy needs the same update or
        // renaming a mention outside the cached top-N appears to succeed and then snaps back.
        setResolved((prev) =>
          prev && prev.id === mention.id && prev.mention
            ? { ...prev, mention: { ...prev.mention, name: trimmedDraft, canonicalName: plan.canonicalName } }
            : prev,
        );
        return;
      }

      if (plan.action === 'conflict') {
        Alert.alert('Rename failed', 'That name conflicts with another mention. Please try a different one.');
        return;
      }

      Alert.alert(
        'A mention with that name exists',
        `"${plan.existingLabel}" already exists. Merge this one into it?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Merge',
            onPress: () => {
              void (async () => {
                setBusy(true);
                try {
                  // The survivor keeps its own name, so this screen's subject is gone
                  // afterwards — leave rather than render a mention that no longer exists.
                  await mergePersons(plan.collisionId, mention.id);
                  // Cleared before navigating: the pop normally unmounts this screen, but if
                  // it does not complete the screen would be left disabled with a permanent
                  // "Saving…" and no way back out of it.
                  if (mounted.current) setBusy(false);
                  router.back();
                } catch {
                  if (!mounted.current) return;
                  Alert.alert('Merge failed', 'Could not merge these mentions. Please try again.');
                  setBusy(false);
                }
              })();
            },
          },
        ],
      );
    } catch {
      if (!mounted.current) return;
      Alert.alert('Rename failed', 'Could not rename this mention. Please try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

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
          accessibilityLabel="Go back to Mentions"
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          <Text style={styles.backText}>Mentions</Text>
        </TouchableOpacity>
        <ContentMenu
          fields={mentionFields(mention)}
          shareHeading={mention.name || mention.canonicalName}
          contentLabel={mention.type === 'person' ? 'person' : 'mention'}
        />
      </View>

      <View style={styles.body}>
        <View style={styles.hero}>
          {/* GOO-438: avatar tint FILL stays accent; the glyph/initial inside is
              content identifying the mention — accentText. */}
          <View style={styles.avatar}>
            {kindGlyph ? (
              <GoodPartsIcon name={kindGlyph} size={22} color={colors.accentText} />
            ) : (
              <Text style={[type.title2, { color: colors.accentText, fontSize: 22 }]}>
                {(mention.name || mention.canonicalName || '?')[0].toUpperCase()}
              </Text>
            )}
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            {editing ? (
              <View style={{ gap: 8 }}>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  autoFocus
                  editable={!busy}
                  placeholder="Name"
                  placeholderTextColor={colors.textMuted}
                  style={styles.nameInput}
                  accessibilityLabel="Mention name"
                  onSubmitEditing={() => void onRename()}
                  returnKeyType="done"
                />
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <TouchableOpacity activeOpacity={ActiveOpacity} onPress={() => setEditing(false)} disabled={busy} hitSlop={CANCEL_SLOP} accessibilityRole="button">
                    <Text style={styles.renameAction}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity activeOpacity={ActiveOpacity} onPress={() => void onRename()} disabled={busy || !renameDirty} hitSlop={SAVE_SLOP} accessibilityRole="button">
                    <Text style={[styles.renameAction, (busy || !renameDirty) && { opacity: 0.4 }]}>
                      {busy ? 'Saving…' : 'Save'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={[type.title2, { flexShrink: 1 }]}>
                  {mention.name || mention.canonicalName}
                </Text>
                <TouchableOpacity activeOpacity={ActiveOpacity}
                  onPress={() => {
                    setDraft(mention.name || mention.canonicalName || '');
                    setEditing(true);
                  }}
                  hitSlop={RENAME_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel={`Rename ${mention.name || mention.canonicalName}`}
                >
                  <Text style={styles.renameAction}>Rename</Text>
                </TouchableOpacity>
              </View>
            )}
            {/* GOO-438: the chip TONE paints the chip's 11-12px label, so it is a
                text duty — accentText (accent's chip text was 1.98:1 on light
                surface; the chip's 14% tint still reads with the darker tone). */}
            <View style={styles.chipRow}>
              {/* GOO-457: the relationship chip is the editor's entry point — a
                  detected 'coworker' who is actually a friend gets corrected
                  here, and the correction owns the field until cleared. */}
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                onPress={() => setPickingRelationship(true)}
                hitSlop={hitSlopToReach(HitTarget, 24)}
                accessibilityRole="button"
                accessibilityLabel={`Change relationship. Currently ${mentionSubtypeLabel(mention)}`}
              >
                <PartChip label={mentionSubtypeLabel(mention)} tone={colors.accentText} compact />
              </TouchableOpacity>
              {(() => {
                const v = valenceLabel(mention.valence);
                if (!v) return null;
                const tone =
                  v.tone === 'warm' ? colors.success : v.tone === 'tense' ? colors.error : colors.textMuted;
                return <PartChip label={v.label} tone={tone} compact />;
              })()}
            </View>
          </View>
        </View>

        {mention.summary ? (
          <SurfaceCard style={styles.card}>
            <Text style={type.body}>{mention.summary}</Text>
          </SurfaceCard>
        ) : null}

        {/* Hidden while the name is being edited: the reflect modal takes the screen,
            so offering it mid-rename invites losing an unsaved draft to a stray tap. */}
      <RelationshipPicker
        visible={pickingRelationship}
        personName={mention.name || mention.canonicalName}
        current={mention.relationship}
        onClose={() => setPickingRelationship(false)}
        onSelect={(value) => {
          setPickingRelationship(false);
          // Same scope as the rename above: the patch below targets the previous account's
          // mention if the account changed while the update was in flight.
          const session = captureSession(() => useJournalStore.getState().sessionIdentity());
          void useJournalStore
            .getState()
            .updatePersonRelationship(mention.id, value)
            .then(() => {
              if (!session.isCurrent()) return;
              // loadAll refreshed the store copy; the direct-fetch copy needs the
              // same patch or the edit snaps back on uncached mentions.
              setResolved((prev) =>
                prev && prev.id === mention.id && prev.mention
                  ? { ...prev, mention: { ...prev.mention, relationship: value ?? undefined } }
                  : prev,
              );
            })
            .catch(() => Alert.alert('Could not update', 'The relationship change did not save. Please try again.'));
        }}
      />
        {!editing && <ReflectButton subject={mentionSubject(mention)} style={styles.reflect} />}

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

        {relatedParts.length > 0 && (
          <>
            <SectionHead title="Related parts" style={styles.section} />
            <View style={styles.relatedList}>
              {relatedParts.map((p) => {
                const tone =
                  // GOO-437: themed fallback — resolved per render, not baked at load.
                  p.color && HEX_COLOR.test(p.color) ? p.color : roleCategoryToColor(colors, p.roleCategory);
                return (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.relatedChip, { borderColor: tone + '55' }]}
                    activeOpacity={0.74}
                    onPress={() => router.push({ pathname: '/part/[id]', params: { id: p.id } })}
                    accessibilityLabel={`Open the ${p.name} part`}
                    accessibilityRole="button"
                  >
                    <View style={[styles.relatedGlyph, { backgroundColor: tone + '22' }]}>
                      <GoodPartsIcon name={partRoleGlyph(p.roleCategory)} size={15} color={tone} />
                    </View>
                    <Text style={styles.relatedName} numberOfLines={1}>{p.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        <SectionHead title="Where they came up" style={styles.section} />
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : appearances.length === 0 ? (
          <Text style={[type.subheadline, styles.empty]}>No entries recorded for this mention yet.</Text>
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
              <Text style={[type.caption, styles.cap]}>Showing the {APPEARANCE_CAP} most recent.</Text>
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
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingRight: 12, alignSelf: 'flex-start', minHeight: HitTarget, justifyContent: 'center' },
    backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
    body: { paddingHorizontal: 18 },
    hero: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 4 },
    // GOO-438: link-like action label — informational text, accentText.
    renameAction: {
      fontFamily: Typography.headline.fontFamily,
      fontSize: 14,
      color: colors.accentText,
    },
    nameInput: {
      fontFamily: Typography.title2.fontFamily,
      fontSize: Typography.title2.fontSize,
      color: colors.textPrimary,
      borderBottomWidth: 1,
      // GOO-438: the input's underline marks an editable field boundary — a
      // meaningful UI graphic (WCAG 1.4.11 needs 3:1; accent was 2.37:1 on the
      // light background), so it takes the same ink as the action label.
      borderBottomColor: colors.accentText,
      paddingVertical: 4,
    },
    avatar: {
      width: 52,
      height: 52,
      borderRadius: Radius.xl,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent + '22',
    },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    card: { padding: 16, marginTop: 18 },
    reflect: { marginTop: 18, alignSelf: 'flex-start' },
    statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 22, marginTop: 18 },
    stat: { gap: 2 },
    statValue: { ...type.title3 },
    statLabel: { ...type.caption, textTransform: 'uppercase', letterSpacing: Tracking.label },
    section: { paddingHorizontal: 0, paddingTop: 24, paddingBottom: 8 },
    relatedList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    relatedChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      maxWidth: '100%',
      minHeight: HitTarget,
      paddingVertical: 7,
      paddingHorizontal: 11,
      borderRadius: Radius.pill,
      borderWidth: 1,
      backgroundColor: colors.surfaceCard,
    },
    relatedGlyph: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    relatedName: { flexShrink: 1, fontFamily: FontFamilies.sansBold, fontSize: 13.5, fontWeight: '700', color: colors.textPrimary },
    loading: { paddingVertical: 12, alignItems: 'flex-start' },
    empty: { marginTop: 2 },
    appearanceList: { gap: 10 },
    appearance: { padding: 14, borderRadius: Radius.lg, minHeight: HitTarget, justifyContent: 'center' },
    appearanceMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    appearanceDate: { fontFamily: FontFamilies.sansBold, fontSize: 11.5, fontWeight: '700', color: colors.textMuted },
    context: {
      marginTop: 8,
      fontFamily: Typography.body.fontFamily,
      fontSize: 14,
      lineHeight: 20,
      color: colors.textSecondary,
    },
    cap: { textAlign: 'center', paddingTop: 4 },
  });
