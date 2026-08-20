import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, hitSlopToReach, Radius } from '../../design-tokens/spacing';
import { FontFamilies, Tracking } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { useJournalStore } from '../../store/journalStore';
import { USE_SUPABASE } from '../../supabase/config';
import type { PartNameSuggestion } from '../../supabase/journal';
import { canSuggestNames, dedupeSuggestions } from './suggestNames';
import { ActiveOpacity } from '../../design-tokens/interaction';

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
    } catch {
      if (alive.current) setPhase('error');
    } finally {
      busy.current = false;
    }
  };

  const apply = async (name: string) => {
    if (busy.current) return;
    busy.current = true;
    setApplying(name);
    // Release the lock + clear the applying state at each terminal point. The
    // collision alert holds the lock until the user picks an action, so it can't
    // be released in a finally.
    const release = () => {
      busy.current = false;
      if (alive.current) setApplying(null);
    };
    let result: Awaited<ReturnType<typeof renamePart>>;
    try {
      result = await renamePart(partId, name);
    } catch {
      if (alive.current) {
        Alert.alert('Could not rename', 'Something went wrong applying that name. Please try again.');
      }
      release();
      return;
    }
    if (!alive.current) {
      busy.current = false;
      return;
    }
    if (result.collision) {
      // Collision without a target id: the name is taken but we can't offer a
      // merge — surface an error instead of silently treating it as applied.
      if (!result.collisionPartId) {
        Alert.alert('That name is taken', 'Another part already uses that name. Try a different one.');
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
              void (async () => {
                try {
                  await mergeParts(collisionId, partId, name);
                  // Release before navigating — if back is a no-op (empty stack),
                  // the card must not stay locked.
                  release();
                  router.back();
                } catch {
                  if (alive.current) {
                    Alert.alert(
                      'Could not merge',
                      'Something went wrong merging these parts. Please try again.',
                    );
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

  // A part with no entries has nothing to ground a suggestion on.
  if (!canSuggestNames(entryCount)) {
    return (
      <Text style={[type.caption, styles.hint]}>
        Journal more entries to get naming suggestions.
      </Text>
    );
  }

  if (phase === 'loading') {
    return (
      <View style={styles.rowStart}>
        <ActivityIndicator color={colors.textMuted} size="small" />
        <Text style={[type.caption, styles.loadingText]}>Finding names…</Text>
      </View>
    );
  }

  if (phase === 'ready') {
    return (
      <View style={styles.suggestions}>
        <View style={styles.suggestionsHead}>
          <Text style={[type.caption, styles.eyebrow]}>A FEW IDEAS</Text>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={() => setPhase('idle')}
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
                <Text style={styles.chipText}>{s.name}</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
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

  return (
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
}

// GOO-439: dims are the rendered caption-text visuals of these inline text buttons.
const DISMISS_SLOP = hitSlopToReach(48, 16);
const RETRY_SLOP = hitSlopToReach(32, 16);

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    hint: { color: colors.textMuted, marginTop: 12 },
    rowStart: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
    loadingText: { color: colors.textMuted },
    retry: { color: colors.primary, fontFamily: FontFamilies.sansBold, fontWeight: '700' },
    suggestBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: HitTarget,
      gap: 6,
      alignSelf: 'flex-start',
      marginTop: 12,
      paddingVertical: 8,
      paddingHorizontal: 13,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    suggestBtnText: { fontFamily: FontFamilies.sansBold, fontSize: 13.5, fontWeight: '700', color: colors.primary },
    suggestions: { marginTop: 14, gap: 8 },
    suggestionsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    eyebrow: { color: colors.textSecondary, letterSpacing: Tracking.label },
    dismiss: { color: colors.textMuted, fontFamily: FontFamilies.sansBold, fontWeight: '700' },
    disabled: { opacity: 0.4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      minHeight: HitTarget,
      justifyContent: 'center',
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.accent + '55',
      backgroundColor: colors.accent + '14',
    },
    chipApplying: { opacity: 0.7, minWidth: 60, alignItems: 'center' },
    chipText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  });
