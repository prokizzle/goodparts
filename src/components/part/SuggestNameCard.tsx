import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, hitSlopToReach, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { useJournalStore } from '../../store/journalStore';
import { captureSession } from '../../store/sessionScope';
import { USE_SUPABASE } from '../../supabase/config';
import type { PartNameSuggestion } from '../../supabase/journal';
import { canSuggestNames, dedupeSuggestions } from './suggestNames';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { InlineError } from '../primitives/InlineError';
import { CollectionConsentNoteAuto } from '../consent/CollectionConsentNote';
import { isCollectionGrantRequired } from '../../services/collectionGrant';
import { Skeleton } from '../primitives/Skeleton';
import { LOADING_REGION_A11Y } from '../primitives/skeletonLayout';

interface SuggestNameCardProps {
  partId: string;
  partName: string;
  /** The part's entry count — suggestions need at least one entry to ground on. */
  entryCount: number | null | undefined;
}

// The suggestion request calls the LLM at the edge; cap the wait so a hung request
// surfaces a retry rather than spinning forever (GOO-315 "loading with timeout").
const REQUEST_TIMEOUT_MS = 15_000;
// The spec wants a small set of options — request this many and cap the render, so
// the chip count can't drift with the backend default (GOO-315).
const MAX_SUGGESTIONS = 3;

type Phase = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

// Shown under the chips (next to the action that failed), not in a system Alert.
export const RENAME_FAILED = 'Something went wrong applying that name. Please try again.';
export const NAME_TAKEN = 'Another part already uses that name. Try a different one.';
export const MERGE_FAILED = 'Something went wrong merging these parts. Please try again.';
/** Placeholder chip widths while names load — three, like the capped result. */
const SKELETON_CHIP_WIDTHS = [96, 80, 112] as const;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  // Clear the timer once either side settles so it doesn't fire (and reject) after
  // the request already resolved.
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** "Suggest a name" affordance on the part detail screen (GOO-315): fetches 2-3 AI
 *  name ideas grounded in the part's entries, and applies the tapped one via the
 *  existing rename path (offering a merge on a name collision). */
export function SuggestNameCard({ partId, partName, entryCount }: SuggestNameCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const router = useRouter();
  const suggestPartNames = useJournalStore((s) => s.suggestPartNames);
  const renamePart = useJournalStore((s) => s.renamePart);
  const mergeParts = useJournalStore((s) => s.mergeParts);

  const [phase, setPhase] = useState<Phase>('idle');
  const [suggestions, setSuggestions] = useState<PartNameSuggestion[]>([]);
  const [applying, setApplying] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  // A fetch the store refused for the collection grant (GOO-918): nothing was sent.
  const [fetchRefusal, setFetchRefusal] = useState<string | null>(null);

  // The requests outlive a quick back-navigation; don't setState after unmount.
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // Kept current every render so an in-flight request dedupes against the latest
  // name (a rename landing mid-request must not let the new name slip back in).
  const partNameRef = useRef(partName);
  partNameRef.current = partName;

  // Synchronous concurrency lock. The `applying`/`phase` state guards update async,
  // so a fast double-tap can slip past them and start overlapping fetches or
  // renames; this ref blocks that. Only one fetch-or-apply runs at a time.
  const busy = useRef(false);

  const fetchSuggestions = async () => {
    if (busy.current) return;
    busy.current = true;
    setPhase('loading');
    setFetchRefusal(null);
    try {
      const res = await withTimeout(suggestPartNames(partId, MAX_SUGGESTIONS), REQUEST_TIMEOUT_MS);
      if (!alive.current) return;
      const cleaned = dedupeSuggestions(res.suggestions, partNameRef.current).slice(0, MAX_SUGGESTIONS);
      if (res.source === 'insufficient' || cleaned.length === 0) {
        setPhase('empty');
        return;
      }
      setSuggestions(cleaned);
      setPhase('ready');
    } catch (error) {
      if (!alive.current) return;
      // The edge function quotes the person's entries to the LLM, so the store refuses the fetch
      // without the collection grant. Nothing was sent: say so beside the switch, keep the button.
      if (isCollectionGrantRequired(error)) {
        setFetchRefusal(error.message);
        setPhase('idle');
        return;
      }
      setPhase('error');
    } finally {
      busy.current = false;
    }
  };

  const apply = async (name: string) => {
    if (busy.current) return;
    busy.current = true;
    setApplying(name);
    setApplyError(null);
    // Release the lock + clear the applying state at each terminal point. The
    // collision alert holds the lock until the user picks an action, so it can't
    // be released in a finally.
    const release = () => {
      busy.current = false;
      if (alive.current) setApplying(null);
    };
    // Captured before `partId` is sent: the rename, its collision Alert and the merge that
    // Alert offers can each finish after an account switch, and must then not act on the
    // previous account's part through the new account's writes or navigation.
    const session = captureSession(() => useJournalStore.getState().sessionIdentity());
    let result: Awaited<ReturnType<typeof renamePart>>;
    try {
      result = await renamePart(partId, name);
    } catch (error) {
      // A refusal for the collection grant (GOO-918) sent nothing, and says so; the note beside the
      // chips offers the switch.
      if (alive.current && session.isCurrent()) setApplyError(isCollectionGrantRequired(error) ? error.message : RENAME_FAILED);
      release();
      return;
    }
    if (!alive.current) {
      busy.current = false;
      return;
    }
    if (!session.isCurrent()) {
      release();
      return;
    }
    if (result.collision) {
      // Collision without a target id: the name is taken but we can't offer a
      // merge — surface an error instead of silently treating it as applied.
      if (!result.collisionPartId) {
        setApplyError(NAME_TAKEN);
        release();
        return;
      }
      const collisionId = result.collisionPartId;
      Alert.alert(
        'That name is taken',
        `Another part is already "${name}". Merge this one into it?`,
        [
          { text: 'Cancel', style: 'cancel', onPress: release },
          {
            text: 'Merge',
            style: 'destructive',
            onPress: () => {
              if (!session.isCurrent()) {
                release();
                return;
              }
              void (async () => {
                try {
                  await mergeParts(collisionId, partId, name);
                  // Release before navigating — if back is a no-op (empty stack),
                  // the card must not stay locked.
                  release();
                  if (session.isCurrent()) router.back();
                } catch (error) {
                  if (alive.current && session.isCurrent()) {
                    setApplyError(isCollectionGrantRequired(error) ? error.message : MERGE_FAILED);
                  }
                  release();
                }
              })();
            },
          },
        ],
        // cancelable so an Android back-button dismiss still fires onDismiss and
        // releases the lock — otherwise the card stays permanently busy.
        { cancelable: true, onDismiss: release },
      );
      return;
    }
    // Applied — the store reloads parts, so the header name updates; close the card.
    if (alive.current) {
      setSuggestions([]);
      setPhase('idle');
    }
    release();
  };

  // Suggestions are a Supabase-only feature (the edge function). In the legacy
  // Firebase mode the store action always throws, so hide the affordance entirely.
  if (!USE_SUPABASE) return null;

  // A part with no entries has nothing to ground a suggestion on. Its one action is
  // the part screen's own Reflect button, rendered just below this card — a second
  // copy here would put two identical buttons on one screen, so the hint points at it.
  if (!canSuggestNames(entryCount)) {
    return (
      <Text style={[type.caption, styles.hint]}>
        Reflect on this part to get naming suggestions.
      </Text>
    );
  }

  if (phase === 'loading') {
    return (
      <View {...LOADING_REGION_A11Y} accessibilityLabel="Finding names" style={[styles.chips, styles.loading]}>
        {SKELETON_CHIP_WIDTHS.map((width) => (
          <Skeleton key={width} width={width} height={HitTarget} radius={Radius.pill} />
        ))}
      </View>
    );
  }

  if (phase === 'ready') {
    return (
      <View style={styles.suggestions}>
        <View style={styles.suggestionsHead}>
          <Text style={[type.captionLabel, styles.eyebrow]}>A FEW IDEAS</Text>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => {
              setApplyError(null);
              setPhase('idle');
            }}
            disabled={applying !== null}
            hitSlop={DISMISS_SLOP}
            accessibilityLabel="Dismiss suggestions"
            accessibilityRole="button"
          >
            <Text style={[type.caption, styles.dismiss, applying !== null && styles.disabled]}>
              Dismiss
            </Text>
          </TouchableOpacity>
        </View>
        <View style={styles.chips}>
          {suggestions.map((s) => (
            <TouchableOpacity
              key={s.name}
              style={[styles.chip, applying === s.name && styles.chipApplying]}
              activeOpacity={0.75}
              disabled={applying !== null}
              onPress={() => apply(s.name)}
              accessibilityLabel={`Rename this part to ${s.name}`}
              accessibilityRole="button"
            >
              {applying === s.name ? (
                <ActivityIndicator color={colors.primary} size="small" />
              ) : (
                <Text style={styles.chipText} numberOfLines={1}>{s.name}</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
        {applyError ? <InlineError message={applyError} /> : null}
        <CollectionConsentNoteAuto />
      </View>
    );
  }

  if (phase === 'empty') {
    return (
      <View style={styles.rowStart}>
        <Text style={[type.caption, styles.hint]}>No name ideas yet. Journal a bit more.</Text>
        <TouchableOpacity activeOpacity={ActiveOpacity}
          onPress={fetchSuggestions}
          hitSlop={RETRY_SLOP}
          accessibilityLabel="Try suggesting a name again"
          accessibilityRole="button"
        >
          <Text style={[type.caption, styles.retry]}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (phase === 'error') {
    return (
      <View style={styles.rowStart}>
        <Text style={[type.caption, styles.hint]}>Couldn&apos;t get suggestions.</Text>
        <TouchableOpacity activeOpacity={ActiveOpacity}
          onPress={fetchSuggestions}
          hitSlop={RETRY_SLOP}
          accessibilityLabel="Try suggesting a name again"
          accessibilityRole="button"
        >
          <Text style={[type.caption, styles.retry]}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const suggestButton = (
    <TouchableOpacity
      onPress={fetchSuggestions}
      style={styles.suggestBtn}
      activeOpacity={0.75}
      accessibilityLabel="Suggest a name for this part"
      accessibilityRole="button"
    >
      <GoodPartsIcon name="sparkles" size={15} color={colors.primary} />
      <Text style={styles.suggestBtnText}>Suggest a name</Text>
    </TouchableOpacity>
  );
  if (!fetchRefusal) return suggestButton;
  return (
    <View style={styles.suggestions}>
      {suggestButton}
      <InlineError message={fetchRefusal} />
      <CollectionConsentNoteAuto />
    </View>
  );
}

// GOO-439: dims are the rendered caption-text visuals of these inline text buttons.
const DISMISS_SLOP = hitSlopToReach(48, 16);
const RETRY_SLOP = hitSlopToReach(32, 16);

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    hint: { color: colors.textMuted, marginTop: Spacing.md },
    rowStart: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.md },
    loading: { marginTop: Spacing.md },
    retry: { color: colors.primary, fontFamily: FontFamilies.sansBold, fontWeight: '700' },
    suggestBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: HitTarget,
      gap: Spacing.sm,
      alignSelf: 'flex-start',
      marginTop: Spacing.md,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    suggestBtnText: { fontFamily: FontFamilies.sansBold, fontSize: 13.5, fontWeight: '700', color: colors.primary },
    suggestions: { marginTop: Spacing.md, gap: Spacing.sm },
    suggestionsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    eyebrow: { color: colors.textSecondary },
    dismiss: { color: colors.textMuted, fontFamily: FontFamilies.sansBold, fontWeight: '700' },
    disabled: { opacity: 0.4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    chip: {
      minHeight: HitTarget,
      justifyContent: 'center',
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.pill,
      borderWidth: 1,
      // primary, like the Suggest button and Retry on this card: one accent per view.
      borderColor: colors.primary + '55',
      backgroundColor: colors.primary + '14',
    },
    chipApplying: { opacity: 0.7, minWidth: 60, alignItems: 'center' },
    chipText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  });
