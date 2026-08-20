import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius } from '../../design-tokens/spacing';
import { FontFamilies, Tracking } from '../../design-tokens/typography';
import { useJournalStore } from '../../store/journalStore';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { selectMergeCandidates } from '../part/mergeCandidates';

/** Surfaces the top "these two might be the same person" disambiguation candidate on
 *  the Mentions tab (GOO-330), so it's actionable in context. Merge folds them
 *  (merge_persons keeps the primary's name); Not now retires the prompt. Renders
 *  nothing when there are no candidates.
 */
export function PersonMergeCandidateBanner() {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const mentions = useJournalStore((s) => s.mentions);
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const mergePersons = useJournalStore((s) => s.mergePersons);
  const resolvePrompt = useJournalStore((s) => s.resolvePrompt);
  const [busy, setBusy] = useState<'merge' | 'dismiss' | null>(null);

  const candidate = useMemo(
    () => selectMergeCandidates(serverPrompts, mentions, 'person')[0] ?? null,
    [serverPrompts, mentions],
  );
  if (!candidate) return null;

  const { prompt, primary, secondary } = candidate;

  const onMerge = async () => {
    if (busy) return;
    setBusy('merge');
    try {
      await mergePersons(primary.id, secondary.id);
      await resolvePrompt(prompt.id, 'answered').catch((e) => Sentry.captureException(e));
    } catch {
      Alert.alert('Merge failed', 'We couldn’t merge these people. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const onDismiss = async () => {
    if (busy) return;
    setBusy('dismiss');
    try {
      await resolvePrompt(prompt.id, 'dismissed');
    } catch {
      Alert.alert('Something went wrong', 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.banner}>
      {/* GOO-438: sparkle stays `accent` — decorative ornament; the eyebrow
          text beside it (textSecondary ink) carries all the information, so
          this is not a 1.4.11 meaningful graphic. */}
      <View style={styles.head}>
        <GoodPartsIcon name="sparkles" size={15} color={colors.accent} />
        <Text style={[type.caption, styles.eyebrow]}>THESE MIGHT BE THE SAME PERSON</Text>
      </View>
      <Text style={styles.names} numberOfLines={2}>
        {primary.name} <Text style={styles.dot}>·</Text> {secondary.name}
      </Text>
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={onMerge}
          disabled={busy !== null}
          style={[styles.mergeBtn, busy !== null && styles.disabled]}
          activeOpacity={0.8}
          accessibilityLabel={`Merge ${primary.name} and ${secondary.name}`}
          accessibilityRole="button"
        >
          {busy === 'merge' ? (
            <ActivityIndicator size="small" color={colors.textOnPrimary} />
          ) : (
            <Text style={styles.mergeText}>Merge</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onDismiss}
          disabled={busy !== null}
          style={styles.dismissBtn}
          activeOpacity={0.7}
          accessibilityLabel="Dismiss this suggestion"
          accessibilityRole="button"
        >
          <Text style={[styles.dismissText, busy !== null && styles.disabled]}>Not now</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    banner: {
      marginHorizontal: 18,
      marginBottom: 12,
      padding: 15,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceCard,
      borderWidth: 1,
      borderColor: colors.accent + '33',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    eyebrow: { color: colors.textSecondary, letterSpacing: Tracking.label },
    names: { marginTop: 8, ...type.title3 },
    dot: { color: colors.textMuted },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
    mergeBtn: {
      minWidth: 84,
      minHeight: HitTarget,
      paddingHorizontal: 18,
      borderRadius: Radius.pill,
      backgroundColor: colors.accentDeep,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // GOO-437: on-accentDeep ink — textOnPrimary flips per palette (white was 2.67:1 in dark).
    mergeText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '700', color: colors.textOnPrimary },
    dismissBtn: { minHeight: HitTarget, paddingHorizontal: 8, justifyContent: 'center' },
    dismissText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    disabled: { opacity: 0.5 },
  });
