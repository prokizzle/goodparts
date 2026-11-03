import { useBackLabel } from '../../src/components/navigation/backLabel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, View, Text, TouchableOpacity, StyleSheet, TextInput, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontFamilies, Typography } from '../../src/design-tokens/typography';
import { HitTarget, Radius, Spacing, hitSlopToReach } from '../../src/design-tokens/spacing';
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
import { mentionTypeGlyph } from '../../src/components/mentionTypeGlyph';
import { mentionSubtypeLabel, valenceLabel } from '../../src/components/mention/mentionLabel';
import { RelationshipPicker } from '../../src/components/mention/RelationshipPicker';
import { CollectionConsentNote } from '../../src/components/consent/CollectionConsentNote';
import { useCollectionGrant } from '../../src/hooks/useCollectionGrant';
import { isCollectionGrantRequired } from '../../src/services/collectionGrant';
import { isRenameDirty, planRename } from '../../src/components/mention/mentionRename';
import { roleCategoryToColor } from '../../src/design-tokens/colors';
import { useJournalStore, type FSMention } from '../../src/store/journalStore';
import { formatEntryDate } from '../../src/components/journal/journalEntrySelectors';
import { useTheme } from '../../src/theme/ThemeContext';
import type { RelatedPart } from '../../src/supabase/journal';
import { ContentMenu } from '../../src/components/ContentMenu';
import { ReflectButton } from '../../src/components/ReflectButton';
import { LetterButton } from '../../src/components/letter/LetterButton';
import { RecentLetters } from '../../src/components/letter/RecentLetters';
import { mentionSubject } from '../../src/data/reflectSubject';
import { mentionFields } from '../../src/services/contentActions';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { accountDataKey, useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import { useKeyedLoad } from '../../src/hooks/useKeyedLoad';
import { captureSession } from '../../src/store/sessionScope';
import * as Sentry from '@sentry/react-native';
import { readRemainingLibraryRows } from '../../src/supabase/entryDeleteReviewReads';
import { confirmDestructive } from '../../src/components/primitives/confirmDestructive';
import { addAppBreadcrumb } from '../../src/services/sentry';
import { isPersonDeleteUnavailable } from '../../src/services/personDeleteAvailability';
import { deleteLibraryItems, libraryDeleteDeps, reloadAfterLibraryDelete } from '../../src/services/libraryDelete';
import {
  DELETE_PERSON_COPY,
  deletePersonConfirmBody,
  deletePersonConfirmTitle,
  deletePersonFailure,
} from '../../src/components/journal/libraryDeleteCopy';

type Appearance = { entryId: string; context: string | null; createdAt: string | null };

// Max appearances loaded + rendered (passed to loadMentionAppearances as the limit).
const APPEARANCE_CAP = 100;
// Rows mounted with the screen; the rest render as the list scrolls (goodparts-bs5, PERF-10).
const APPEARANCE_FIRST_RENDER = 12;
const NO_APPEARANCES: Appearance[] = [];
const appearanceKey = (a: Appearance, i: number) => `${a.entryId}-${i}`;
const AppearanceGap = () => <View style={{ height: Spacing.sm }} />;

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
  // goodparts-avw: names the tab Back returns to, or none; goodparts-qzz replaces it with the native header.
  const back = useBackLabel();
  const insets = useSafeAreaInsets();
  const { colors, type } = useTheme();
  const styles = useMemo(() => makeStyles(colors, type), [colors, type]);

  const storeMention = useJournalStore((s) => s.mentions.find((m) => m.id === id));
  const loadMention = useJournalStore((s) => s.loadMention);
  const loadMentionAppearances = useJournalStore((s) => s.loadMentionAppearances);
  const loadRelatedParts = useJournalStore((s) => s.loadRelatedParts);
  const renamePerson = useJournalStore((s) => s.renamePerson);
  const mergePersons = useJournalStore((s) => s.mergePersons);
  const deletePerson = useJournalStore((s) => s.deletePerson);
  const deletePart = useJournalStore((s) => s.deletePart);
  const loadAll = useJournalStore((s) => s.loadAll);
  const mentions = useJournalStore((s) => s.mentions);

  // Direct-fetch result keyed by id, so a stale fetch can't show for another mention.
  // `failed` keeps a rejected fetch apart from "not found", so an outage offers Retry.
  const [resolved, setResolved] = useState<{ id: string; mention: FSMention | null; failed?: boolean } | null>(null);
  // Bumped on an account switch: when a direct fetch is pending, `resolved` is already null,
  // so clearing it alone would not restart the fetch for the new account.
  const [directAttempt, setDirectAttempt] = useState(0);
  // Both lists are keyed by id, so a previous mention's rows can never show for
  // this one, and a failed load is an error rather than an empty section.
  const loadAppearances = useCallback(
    (personId: string): Promise<Appearance[]> => loadMentionAppearances(personId, APPEARANCE_CAP),
    [loadMentionAppearances],
  );
  const appearanceLoad = useKeyedLoad(id, loadAppearances);
  const relatedLoad = useKeyedLoad<RelatedPart[]>(id, loadRelatedParts);
  const retryAppearances = appearanceLoad.retry;
  const retryRelated = relatedLoad.retry;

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
      // Reload for the new account rather than leaving the previous one's rows.
      retryAppearances();
      retryRelated();
    }, [retryAppearances, retryRelated]),
  );
  // Rename is opt-in rather than an always-live field: this screen is mostly read-only,
  // and a bare TextInput on the title invites edits nobody meant to make.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [pickingRelationship, setPickingRelationship] = useState(false);
  // Set when a delete found the database without delete_person; the flag module holds it for the run.
  const [deleteUnavailableSeen, setDeleteUnavailableSeen] = useState(false);
  // GOO-918: a name or a relationship is never sent without the collection grant.
  const collection = useCollectionGrant();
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
        if (alive) setResolved({ id, mention: null, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [id, storeMention, resolved, loadMention, directAttempt]);

  // Before the early return below: hooks run on every render.
  const appearances = appearanceLoad.view.status === 'ready' ? appearanceLoad.view.value : NO_APPEARANCES;
  const renderAppearance = useCallback(({ item: a }: { item: Appearance }) => {
    const dateLabel = a.createdAt ? formatEntryDate(new Date(a.createdAt)).date : null;
    return (
      <PressableSurface
        elevated={false}
        style={[styles.appearance, styles.appearanceInset]}
        onPress={() => router.push({ pathname: '/entry/[id]', params: { id: a.entryId } })}
        accessibilityLabel={`Open the entry from ${dateLabel ?? 'this mention'}`}
      >
        <View style={styles.appearanceMeta}>
          <Text style={styles.appearanceDate}>{dateLabel ?? 'Entry'}</Text>
          <GoodPartsIcon name="chevronRight" size={15} color={colors.textMuted} />
        </View>
        {a.context ? <Text style={styles.context} numberOfLines={3}>{a.context}</Text> : null}
      </PressableSurface>
    );
  }, [styles, router, colors.textMuted]);

  if (!mention) {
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
        {!mentionResolved ? (
          <View style={styles.notFoundLoading}>
            <SkeletonRows count={1} />
            <SkeletonCards count={1} />
          </View>
        ) : resolved?.failed ? (
          // Clearing `resolved` re-runs the direct fetch above.
          <InlineError
            message="Couldn’t load this mention."
            onRetry={() => setResolved(null)}
            style={styles.notFoundTitle}
          />
        ) : (
          <>
            <Text style={[type.title2, styles.notFoundTitle]}>Mention not found</Text>
            <Text style={[type.subheadline, styles.notFoundBody]}>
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
            // Irreversible: this mention is folded into the other and its screen closes.
            style: 'destructive',
            onPress: () => {
              // The Alert can be answered after an account switch; these ids belong to the
              // account the rename ran under, so never merge them through another account.
              if (!session.isCurrent()) return;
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
                  if (session.isCurrent()) router.back();
                } catch {
                  if (!mounted.current) return;
                  if (!session.isCurrent()) {
                    setBusy(false);
                    return;
                  }
                  Alert.alert('Merge failed', 'Could not merge these mentions. Please try again.');
                  setBusy(false);
                }
              })();
            },
          },
        ],
      );
    } catch (error) {
      if (!mounted.current) return;
      // Refused without the collection grant: nothing was sent, the editor keeps the typed name,
      // and the inline note says why and offers the switch. No alert.
      if (isCollectionGrantRequired(error)) return;
      Alert.alert('Rename failed', 'Could not rename this mention. Please try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const personName = mention.name || mention.canonicalName;
  // GOO-1041: people only (the words say "your people"), on Supabase, while delete_person exists.
  const showDeletePerson =
    mention.type === 'person' && !deleteUnavailableSeen && !isPersonDeleteUnavailable();

  const onDeletePerson = () => {
    if (busy) return;
    const personId = mention.id;
    const nameAtOffer = personName;
    // Captured as the confirm opens, as the entry delete does: the Alert can be answered after an
    // account switch, and this person id belongs to the account it was offered in.
    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
    confirmDestructive({
      title: deletePersonConfirmTitle(nameAtOffer),
      message: deletePersonConfirmBody(nameAtOffer),
      confirmLabel: DELETE_PERSON_COPY.confirmLabel,
      onConfirm: () => {
        if (!offeredIn.isCurrent()) return;
        void (async () => {
          setBusy(true);
          // Deletes, then reads the server again: only a person the read no longer finds counts.
          const deps = libraryDeleteDeps(
            { deletePart, deletePerson, loadAll: () => loadAll() },
            offeredIn.uid,
            readRemainingLibraryRows,
          );
          const outcome = await deleteLibraryItems([{ kind: 'person', id: personId }], deps);
          if (mounted.current) setBusy(false);
          if (!offeredIn.isCurrent()) return;
          // Counts only: never the name.
          addAppBreadcrumb('library', 'person delete', {
            deleted: outcome.deleted,
            failed: outcome.failed,
            unavailable: outcome.unavailable,
          });
          for (const e of outcome.errors) Sentry.captureException(e, { tags: { flow: 'personDelete' } });
          if (outcome.unavailable > 0) {
            // The database predates delete_person: hide the row and say nothing.
            if (mounted.current) setDeleteUnavailableSeen(true);
            return;
          }
          if (outcome.deleted > 0) {
            // No alert: leaving is the receipt. Leave before the reload, which drops the person
            // from the store and would show this screen's "not found" state first.
            if (mounted.current) router.back();
          } else if (mounted.current) {
            // A back swipe while the delete ran: no failure over an unrelated screen.
            Alert.alert(deletePersonFailure(nameAtOffer));
          }
          // One bounded reload, after: the delete itself did not reload.
          const reloadError = await reloadAfterLibraryDelete(deps);
          if (reloadError) Sentry.captureException(reloadError, { tags: { flow: 'personDelete' } });
        })();
      },
    });
  };

  // goodparts-bs5 (PERF-10): a FlatList, so the push animation mounts the first rows rather than
  // all of up to APPEARANCE_CAP. The screen above the rows is the header; the delete row the footer.
  return (
    <FlatList
      data={appearances}
      keyExtractor={appearanceKey}
      renderItem={renderAppearance}
      ItemSeparatorComponent={AppearanceGap}
      initialNumToRender={APPEARANCE_FIRST_RENDER}
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: Spacing.xxxl }}
      style={{ backgroundColor: colors.background }}
      ListHeaderComponent={<>
      <View style={styles.header}>
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={back.accessibilityLabel}
        >
          <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
          {back.label ? <Text style={styles.backText}>{back.label}</Text> : null}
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
          <View style={styles.heroText}>
            {editing ? (
              <View style={styles.renameStack}>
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
                <View style={styles.renameActions}>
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
              <View style={styles.nameRow}>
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
                // One neutral tone for every valence: the relationship chip already
                // carries the view's accent, and the word ("Warm", "Tense") says it.
                return <PartChip label={v.label} tone={colors.textSecondary} compact />;
              })()}
            </View>
          </View>
        </View>

        <CollectionConsentNote gate={collection} />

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
        // Without the grant the choices are held and the note sits in the sheet, so typed words
        // stay there until the switch is on (GOO-918).
        blocked={collection.status !== 'granted'}
        notice={<CollectionConsentNote gate={collection} />}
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
            .catch((error: unknown) => {
              // Refused without the collection grant: the inline note says why. No alert.
              if (isCollectionGrantRequired(error)) return;
              Alert.alert('Could not update', 'The relationship change did not save. Please try again.');
            });
        }}
      />
        {!editing && (
          <View style={styles.invitations}>
            <ReflectButton subject={mentionSubject(mention)} />
            {/* An unsent letter to this person (GOO-787). People only: a letter is never to a
                pet, a place or a situation, and the letter door refuses one. */}
            {mention.type === 'person' ? <LetterButton kind="person" personId={mention.id} name={mention.name} /> : null}
          </View>
        )}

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

        {/* Letters to this person (GOO-787): rows only, and no count joins the stats. */}
        {mention.type === 'person' ? <RecentLetters personId={mention.id} /> : null}

        {relatedLoad.view.status === 'error' && (
          <>
            <SectionHead title="Related parts" style={styles.section} />
            <InlineError message="Couldn’t load the related parts." onRetry={relatedLoad.retry} />
          </>
        )}
        {relatedLoad.view.status === 'ready' && relatedLoad.view.value.length > 0 && (
          <>
            <SectionHead title="Related parts" style={styles.section} />
            <View style={styles.relatedList}>
              {relatedLoad.view.value.map((p) => {
                const tone =
                  // GOO-437: themed fallback — resolved per render, not baked at load.
                  p.color && HEX_COLOR.test(p.color) ? p.color : roleCategoryToColor(colors, p.roleCategory);
                return (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.relatedChip, { borderColor: tone + '55' }]}
                    activeOpacity={ActiveOpacity}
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
        {appearanceLoad.view.status === 'loading' ? (
          <SkeletonCards count={3} lines={2} style={styles.loading} />
        ) : appearanceLoad.view.status === 'error' ? (
          <InlineError message="Couldn’t load where this mention came up." onRetry={appearanceLoad.retry} />
        ) : appearanceLoad.view.value.length === 0 ? (
          <View style={styles.empty}>
            <Text style={type.subheadline}>No entries recorded for this mention yet.</Text>
            <TouchableOpacity
              activeOpacity={ActiveOpacity}
              onPress={() => router.replace('/journal')}
              style={styles.emptyAction}
              accessibilityRole="button"
            >
              <Text style={styles.renameAction}>Back to journal</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
      </>}
      ListFooterComponent={
      <View style={styles.body}>
        {appearances.length >= APPEARANCE_CAP && (
          <Text style={[type.caption, styles.cap]}>Showing the {APPEARANCE_CAP} most recent.</Text>
        )}

        {/* Last on the screen, as part management's delete is (GOO-1041). */}
        {showDeletePerson ? (
          <TouchableOpacity
            activeOpacity={ActiveOpacity}
            onPress={onDeletePerson}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy }}
            style={[styles.deleteRow, { borderColor: colors.hairline }]}
          >
            <GoodPartsIcon name="alert" size={18} color={colors.error} />
            <Text style={[styles.deleteRowText, { color: colors.errorText }]}>{DELETE_PERSON_COPY.actionLabel}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      }
    />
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
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingVertical: Spacing.xs, paddingRight: Spacing.md, alignSelf: 'flex-start', minHeight: HitTarget, minWidth: HitTarget, justifyContent: 'center' },
    backText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, color: colors.textSecondary },
    body: { paddingHorizontal: Spacing.screenHorizontal },
    hero: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingTop: Spacing.xs },
    heroText: { flex: 1, gap: Spacing.xs },
    renameStack: { gap: Spacing.sm },
    renameActions: { flexDirection: 'row', gap: Spacing.md },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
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
      paddingVertical: Spacing.xs,
    },
    avatar: {
      width: 52,
      height: 52,
      borderRadius: Radius.xl,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent + '22',
    },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    card: { padding: Spacing.cardPadding, marginTop: Spacing.lg },
    invitations: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.lg },
    statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xl, marginTop: Spacing.lg },
    stat: { gap: 2 },
    // Counts and dates: tabular so the stats sit on even digit widths.
    statValue: { ...type.title3, fontVariant: ['tabular-nums'] },
    statLabel: { ...type.captionLabel },
    section: { paddingHorizontal: 0, paddingTop: Spacing.xxl, paddingBottom: Spacing.sm },
    relatedList: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    relatedChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      maxWidth: '100%',
      minHeight: HitTarget,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.pill,
      borderWidth: 1,
      backgroundColor: colors.surfaceCard,
    },
    relatedGlyph: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    relatedName: { flexShrink: 1, fontFamily: FontFamilies.sansBold, fontSize: 13.5, fontWeight: '700', color: colors.textPrimary },
    loading: { paddingVertical: Spacing.xs },
    empty: { marginTop: Spacing.xs, alignItems: 'flex-start' },
    emptyAction: { minHeight: HitTarget, justifyContent: 'center' },
    appearanceInset: { marginHorizontal: Spacing.screenHorizontal },
    appearance: { padding: Spacing.md, borderRadius: Radius.lg, minHeight: HitTarget, justifyContent: 'center' },
    appearanceMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    appearanceDate: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    context: {
      marginTop: Spacing.sm,
      fontFamily: Typography.body.fontFamily,
      fontSize: 14,
      lineHeight: 20,
      color: colors.textSecondary,
    },
    cap: { textAlign: 'center', paddingTop: Spacing.xs },
    deleteRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
      marginTop: Spacing.xxl,
      minHeight: HitTarget,
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.lg,
      borderWidth: 1,
    },
    deleteRowText: { flex: 1, fontFamily: Typography.headline.fontFamily, fontSize: 15 },
  });
