import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  StyleSheet,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type RoleKey } from '../../../src/design-tokens/colors';
import { HitTarget, Radius, Spacing, hitSlopToReach } from '../../../src/design-tokens/spacing';
import { Typography } from '../../../src/design-tokens/typography';
import { useTheme } from '../../../src/theme/ThemeContext';
import {
  confirmDestructive,
  InlineError,
  PartChip,
  Skeleton,
  SkeletonCard,
  LOADING_REGION_A11Y,
  SurfaceCard,
} from '../../../src/components/primitives';
import { GoodPartsIcon } from '../../../src/components/GoodPartsIcon';
import { partRoleGlyph } from '../../../src/components/partRoleGlyph';
import { useJournalStore, type FSPart } from '../../../src/store/journalStore';
import { loadParts } from '../../../src/supabase/journal';
import { ActiveOpacity } from '../../../src/design-tokens/interaction';
import { accountDataKey, useResetOnAccountChange } from '../../../src/hooks/useResetOnAccountChange';
import { captureSession, type SessionScope } from '../../../src/store/sessionScope';
import { CollectionConsentNoteAuto } from '../../../src/components/consent/CollectionConsentNote';
import { isCollectionGrantRequired } from '../../../src/services/collectionGrant';
import { useWindowInsets } from '../../../src/components/securityNotice/ModalSafeArea';
import { modalTopInset } from '../../../src/components/primitives/modalTopInset';

type ActionError = { where: 'name' | 'merge' | 'delete'; message: string };

// Dedicated part-management screen (distinct from the read-only /part/[id]).
// Rename / merge-into / delete, backed by the server owner-scoped RPCs.
export default function ManagePart() {
  const { colors, roles, type } = useTheme();
  const styles = makeStyles(colors);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // The merge picker is a Modal, its own window above any security notice banner (GOO-913).
  const modalInsets = useWindowInsets();

  const parts = useJournalStore((s) => s.parts);
  const loadPart = useJournalStore((s) => s.loadPart);
  const renamePart = useJournalStore((s) => s.renamePart);
  const deletePart = useJournalStore((s) => s.deletePart);
  const mergeParts = useJournalStore((s) => s.mergeParts);

  const cached = parts.find((p) => p.id === id) ?? null;
  const [part, setPart] = useState<FSPart | null>(cached);
  const [name, setName] = useState(cached?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  // The direct fetch below: pending until it settles, then found (part set), missing, or failed.
  const [lookup, setLookup] = useState<'pending' | 'missing' | 'failed'>('pending');
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [actionError, setActionError] = useState<ActionError | null>(null);

  // Seed from a direct fetch if the top-N cache didn't include this part.
  useEffect(() => {
    if (part || !id) return;
    let active = true;
    loadPart(id)
      .then((p) => {
        if (!active) return;
        if (p) {
          setPart(p);
          setName(p.name);
        } else {
          setLookup('missing');
        }
      })
      .catch(() => {
        if (active) setLookup('failed');
      });
    return () => {
      active = false;
    };
  }, [id, part, loadPart, lookupAttempt]);

  // Full parts list for the "merge into" picker: the store cache is only the
  // top-N (loadAll limits parts to 20), so load the complete set when the picker
  // opens so a user with many parts can pick any of them. Falls back to the cache.
  const [pickerParts, setPickerParts] = useState<FSPart[] | null>(null);

  // Drop this screen's own copy when the account changes. It stays mounted while
  // Settings and sign-in are pushed over it, and it falls back to this local copy exactly
  // when the store is empty — which is the state a switch leaves the store in (GOO-556).
  // Also when rows move into the account under the same uid, as a merge does (GOO-523).
  const accountUid = useJournalStore((s) => s.uid);
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(
    accountKey,
    useCallback(() => {
      setPart(null);
      setPickerParts(null);
      // When a lookup is pending `part` is already null, so clearing it would not rerun the
      // lookup; restart it explicitly so the new account's part is fetched.
      setLookup('pending');
      setLookupAttempt((n) => n + 1);
    }, []),
  );
  useEffect(() => {
    if (!mergeOpen || pickerParts) return;
    let active = true;
    // `active` tracks unmount, not the account — and this screen stays mounted across a
    // switch. Both arms re-check the session: the success arm would cache the previous
    // account's parts, and the catch arm closes over a `parts` array captured before the
    // switch. The picker cache wins over the store list, so either would outlive the clear
    // (GOO-556).
    // A session scope rather than a uid comparison: after A -> B -> A the uid matches again,
    // and a request that ran under B would cache B's full part list into this picker.
    const pickerSession = captureSession(() => useJournalStore.getState().sessionIdentity());
    const stillSameAccount = () => pickerSession.isCurrent();
    loadParts(500)
      .then((ps) => {
        if (active && stillSameAccount()) setPickerParts(ps as unknown as FSPart[]);
      })
      .catch(() => {
        if (active && stillSameAccount()) setPickerParts(parts);
      });
    return () => {
      active = false;
    };
  }, [mergeOpen, pickerParts, parts, accountUid]);
  const others = useMemo(
    () => (pickerParts ?? parts).filter((p) => p.id !== id),
    [pickerParts, parts, id],
  );

  if (!part) {
    return (
      <View style={[styles.fill, { paddingTop: insets.top + Spacing.xxxl }]}>
        {lookup === 'failed' ? (
          <View style={styles.body}>
            <InlineError
              message="Couldn’t load this part. Check your connection."
              onRetry={() => {
                setLookup('pending');
                setLookupAttempt((n) => n + 1);
              }}
            />
          </View>
        ) : lookup === 'missing' || !id ? (
          <View style={styles.body}>
            <Text style={[type.title2, { color: colors.textPrimary }]}>Part not found</Text>
          </View>
        ) : (
          <View {...LOADING_REGION_A11Y} style={styles.body}>
            <View style={styles.hero}>
              <Skeleton width={52} height={52} radius={Radius.full} />
              <View style={styles.heroText}>
                <Skeleton width="60%" height={20} />
                <Skeleton width={72} height={16} />
              </View>
            </View>
            <SkeletonCard lines={1} />
            <SkeletonCard lines={2} />
          </View>
        )}
      </View>
    );
  }

  const role = (part.roleCategory || 'unknown').toLowerCase() as RoleKey;
  // GOO-437: themed role fallback at render time; hasOwn because the cast above
  // lies for any role_category outside the known five.
  const roleInfo = Object.hasOwn(roles, role) ? roles[role] : roles.unknown;
  const accent = part.color || roleInfo.color;
  const trimmed = name.trim();
  const dirty = trimmed.length > 0 && trimmed !== part.name;

  const doMerge = async (
    primaryId: string,
    secondaryId: string,
    mergedName: string | undefined,
    // The scope of the moment the merge was OFFERED — when its Alert opened and the part ids
    // were read. Required, with no default: a default would be evaluated when Merge is pressed,
    // and an Alert can be answered after an account switch, so it would capture the NEW account
    // and wave the stale ids through (GOO-556).
    offeredIn: SessionScope,
  ) => {
    if (!offeredIn.isCurrent()) return;
    setBusy(true);
    setActionError(null);
    let navigated = false;
    try {
      await mergeParts(primaryId, secondaryId, mergedName ?? null);
      // And after the RPC: the continuation pops the screen or mutates picker state, which
      // would act on the new account's screen.
      if (!offeredIn.isCurrent()) return;
      // If THIS part was absorbed (it was the secondary), leave the screen.
      if (secondaryId === part.id) {
        navigated = true;
        router.back();
        return;
      }
      setMergeOpen(false);
      // Drop the cached picker list so it re-fetches next open — the just-merged
      // secondary is gone now, and the stale list would still offer it.
      setPickerParts(null);
    } catch (error) {
      // Same scope as the success path: a merge offered under the previous account must not
      // raise an error on the new account's screen either.
      if (!offeredIn.isCurrent()) return;
      // A merge that names the part is refused without the collection grant (GOO-918): nothing was
      // sent, and the inline note under the name says why and offers the switch.
      if (isCollectionGrantRequired(error)) return;
      setActionError({ where: 'merge', message: 'Could not merge these parts. Please try again.' });
    } finally {
      // Don't setState after router.back() unmounts this screen; only un-freeze
      // when we're staying (merge into another part, or a failure).
      if (!navigated) setBusy(false);
    }
  };

  const onRename = async () => {
    if (!dirty) return;
    setBusy(true);
    setActionError(null);
    // The success arm writes the closed-over `part` back with its new name. Across an account
    // switch that is the previous account's part, restored into the local copy this screen
    // falls back to when the store is empty — so B would see A's part again (GOO-556).
    const session = captureSession(() => useJournalStore.getState().sessionIdentity());
    try {
      const res = await renamePart(part.id, trimmed);
      if (!session.isCurrent()) return;
      if (res.collision) {
        if (res.collisionPartId) {
          const targetId = res.collisionPartId;
          const other = parts.find((p) => p.id === targetId);
          confirmDestructive({
            title: 'A part with that name exists',
            message: `"${other?.name ?? trimmed}" already exists. Merge this part into it? This can't be undone.`,
            confirmLabel: 'Merge',
            onConfirm: () => void doMerge(targetId, part.id, trimmed, session),
          });
        } else {
          // collision without a target id shouldn't happen, but never report success.
          setActionError({ where: 'name', message: 'That name conflicts with another part. Please try a different one.' });
        }
      } else {
        setPart({ ...part, name: trimmed, canonicalName: res.canonicalName });
        setName(trimmed); // normalize the field to the saved (trimmed) value
      }
    } catch (error) {
      // Refused without the collection grant (GOO-918): nothing was sent, the typed name stays, and
      // the inline note under the name says why and offers the switch.
      if (isCollectionGrantRequired(error)) return;
      setActionError({ where: 'name', message: 'Could not rename this part. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  const onDelete = () => {
    // Captured as the confirm opens, when `part.id` is read — same reason as doMerge's
    // `offeredIn`: the Alert can be answered after an account switch, and the delete would
    // then send the previous account's part id through the new account's write path.
    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
    confirmDestructive({
      title: 'Delete part?',
      message: `"${part.name}" will be removed. Your entries stay. They just won't be grouped under this part anymore.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        if (!offeredIn.isCurrent()) return;
        setBusy(true);
        setActionError(null);
        let navigated = false;
        try {
          await deletePart(part.id);
          // The continuation pops the screen or reports, both on whatever account is now current.
          if (!offeredIn.isCurrent()) return;
          navigated = true;
          router.back();
        } catch {
          if (!offeredIn.isCurrent()) return;
          setActionError({ where: 'delete', message: 'Could not delete this part. Please try again.' });
        } finally {
          // Same as doMerge: only un-freeze when staying, never after router.back() unmounts.
          if (!navigated) setBusy(false);
        }
      },
    });
  };

  const errorAt = (where: ActionError['where']) =>
    actionError?.where === where ? <InlineError message={actionError.message} /> : null;

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top, paddingBottom: insets.bottom + Spacing.xxxl }}>
        <View style={styles.header}>
          <TouchableOpacity
            activeOpacity={ActiveOpacity}
            onPress={() => router.back()}
            style={styles.backBtn}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Go back to Parts"
          >
            <GoodPartsIcon name="chevronLeft" size={22} color={colors.primary} />
            <Text style={[styles.backText, { color: colors.primary }]}>Parts</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.body}>
          <View style={styles.hero}>
            {/* Part names all start with "The"; show the role glyph, not a monogram. */}
            <View style={[styles.avatar, { backgroundColor: accent + '22' }]}>
              <GoodPartsIcon name={partRoleGlyph(role)} size={24} color={accent} />
            </View>
            <View style={styles.heroText}>
              <Text style={[type.title2, { color: colors.textPrimary }]} numberOfLines={2}>{part.name}</Text>
              <View style={{ flexDirection: 'row' }}>
                <PartChip role={role} label={roleInfo.label} tone={accent} compact />
              </View>
            </View>
          </View>

          {/* Rename */}
          <Text style={[type.microWide, styles.sectionLabel, { color: colors.textSecondary }]}>NAME</Text>
          <SurfaceCard style={styles.card}>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Part name"
              placeholderTextColor={colors.textMuted}
              // The placeholder disappears once the existing name loads; label survives it.
              accessibilityLabel="Part name"
              editable={!busy}
              style={[styles.input, { color: colors.textPrimary }]}
              returnKeyType="done"
              onSubmitEditing={onRename}
            />
          </SurfaceCard>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={onRename}
            disabled={!dirty || busy}
            accessibilityRole="button"
            style={[styles.cta, { backgroundColor: colors.primary, opacity: !dirty || busy ? 0.4 : 1 }]}
          >
            <Text style={[styles.ctaText, { color: colors.textOnPrimary }]}>Save name</Text>
          </TouchableOpacity>
          {errorAt('name')}
          <CollectionConsentNoteAuto />

          {/* Merge */}
          <Text style={[type.microWide, styles.sectionLabel, { color: colors.textSecondary }]}>MERGE</Text>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => setMergeOpen(true)}
            disabled={busy || others.length === 0}
            accessibilityRole="button"
            style={[styles.rowBtn, { borderColor: colors.hairline, opacity: others.length === 0 ? 0.4 : 1 }]}
          >
            <GoodPartsIcon name="merge" size={18} color={colors.textSecondary} />
            <Text style={[styles.rowBtnText, { color: colors.textPrimary }]}>
              Merge another part into this one
            </Text>
            <GoodPartsIcon name="chevronRight" size={18} color={colors.textMuted} />
          </TouchableOpacity>
          {mergeOpen ? null : errorAt('merge')}

          {/* Delete */}
          <Text style={[type.microWide, styles.sectionLabel, { color: colors.textSecondary }]}>DANGER</Text>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={onDelete}
            disabled={busy}
            accessibilityRole="button"
            style={[styles.rowBtn, { borderColor: colors.hairline }]}
          >
            <GoodPartsIcon name="alert" size={18} color={colors.error} />
            <Text style={[styles.rowBtnText, { color: colors.errorText }]}>Delete this part</Text>
          </TouchableOpacity>
          {errorAt('delete')}
        </View>
      </ScrollView>

      {busy ? (
        <View style={styles.busyOverlay} pointerEvents="none">
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : null}

      {/* Merge picker */}
      <Modal visible={mergeOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setMergeOpen(false)}>
        {/* pageSheet is iOS-only; Android renders this as a full-screen edge-to-edge
            dialog, so it needs the top inset or the title and Close sit under the status
            bar (GOO-493). An iOS page sheet starts below the status bar and needs none
            (goodparts-acg); modalTopInset decides. The window's insets, not the screen's:
            under a security notice the screen's top is 0. */}
        <View style={[styles.fill, { paddingTop: modalTopInset(modalInsets.top, 'pageSheet') + Spacing.md, paddingBottom: modalInsets.bottom }]}>
          <View style={styles.modalHead}>
            <Text style={[type.title2, styles.modalTitle, { color: colors.textPrimary }]} numberOfLines={2}>
              Merge into “{part.name}”
            </Text>
            <TouchableOpacity
              activeOpacity={ActiveOpacity}
              onPress={() => setMergeOpen(false)}
              hitSlop={CLOSE_SLOP}
              // The only child is an accessibility-hidden glyph, so the label is the whole name.
              accessibilityRole="button"
              accessibilityLabel="Close merge picker"
            >
              <GoodPartsIcon name="close" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <Text style={[type.caption, styles.modalCaption, { color: colors.textSecondary }]}>
            The part you pick is absorbed into this one and removed.
          </Text>
          {mergeOpen && actionError?.where === 'merge' ? (
            <InlineError message={actionError.message} style={styles.modalError} />
          ) : null}
          <ScrollView>
            {others.map((p) => {
              const rk = (p.roleCategory || 'unknown').toLowerCase() as RoleKey;
              // GOO-437: themed; hasOwn for the same cast-lies reason as above.
              const rInfo = Object.hasOwn(roles, rk) ? roles[rk] : roles.unknown;
              return (
                <TouchableOpacity activeOpacity={ActiveOpacity}
                  key={p.id}
                  disabled={busy}
                  accessibilityRole="button"
                  // The raw text reads "name, role" with no hint of the merge action.
                  accessibilityLabel={`Merge ${p.name} into ${part.name}`}
                  onPress={() => {
                    // Captured as the confirm opens, when these part ids are read — see doMerge.
                    const offeredIn = captureSession(() => useJournalStore.getState().sessionIdentity());
                    confirmDestructive({
                      title: 'Merge parts?',
                      message: `Absorb "${p.name}" into "${part.name}"? This can't be undone.`,
                      confirmLabel: 'Merge',
                      onConfirm: () => void doMerge(part.id, p.id, undefined, offeredIn),
                    });
                  }}
                  style={[styles.pickRow, { borderBottomColor: colors.hairline }]}
                >
                  <View style={[styles.dot, { backgroundColor: rInfo.color }]} />
                  <Text style={[type.body, { color: colors.textPrimary, flex: 1 }]} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={1}>
                    {rInfo.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

// The touchable's bounds are the bare glyph Text's intrinsic size — a '✕' at
// fontSize 18 advances ~12-14pt depending on platform font, NOT an 18pt box.
// 12 is the conservative cross-platform floor.
const CLOSE_SLOP = hitSlopToReach(12, 18);

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.background },
    header: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm, paddingBottom: Spacing.xs },
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, alignSelf: 'flex-start', paddingVertical: Spacing.sm, minHeight: HitTarget },
    backText: { fontFamily: Typography.body.fontFamily, fontSize: 16 },
    body: { paddingHorizontal: Spacing.xl, gap: Spacing.md },
    hero: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg, marginBottom: Spacing.sm },
    heroText: { flex: 1, gap: Spacing.sm },
    avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    sectionLabel: { marginTop: Spacing.lg },
    card: { padding: Spacing.xs },
    input: { fontFamily: Typography.body.fontFamily, fontSize: 16, paddingHorizontal: Spacing.md, paddingVertical: Spacing.md },
    cta: {
      minHeight: HitTarget,
      paddingVertical: Spacing.md,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Spacing.xs,
    },
    ctaText: { fontFamily: Typography.headline.fontFamily, fontSize: 15, fontWeight: '700' },
    rowBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.lg,
      minHeight: HitTarget,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
    },
    rowBtnText: { fontFamily: Typography.body.fontFamily, fontSize: 15, flex: 1 },
    busyOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
    modalHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.md,
      paddingHorizontal: Spacing.xl,
      paddingVertical: Spacing.md,
    },
    modalTitle: { flex: 1 },
    modalCaption: { paddingHorizontal: Spacing.xl, marginBottom: Spacing.sm },
    modalError: { paddingHorizontal: Spacing.xl, marginBottom: Spacing.sm },
    pickRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
      paddingHorizontal: Spacing.xl,
      paddingVertical: Spacing.lg,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    dot: { width: 10, height: 10, borderRadius: 5 },
  });
