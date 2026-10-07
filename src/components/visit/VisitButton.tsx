import { useCallback } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { useJournalStore } from '../../store/journalStore';
import { USE_SUPABASE } from '../../supabase/config';
import { getPartDepthConsent } from '../../supabase/journal';
import { useKeyedLoad } from '../../hooks/useKeyedLoad';
import { accountDataKey, useResetOnAccountChange } from '../../hooks/useResetOnAccountChange';
import {
  DEPTH_CONSENT_COPY_REVIEWED,
  DEPTH_CONSENT_HINT_COPY,
  DEPTH_CONSENT_HINT_COPY_REVIEWED,
  DEPTH_CONSENT_SHEET_COPY_REVIEWED,
} from '../../data/depthConsent';
import {
  consentReadFrom,
  consentReadWithChange,
  visitConsentNeeded,
  visitDepthHintShown,
  visitPromptChoice,
} from './visitPrompt';
import { useDepthConsentChange } from './useDepthConsentChange';
import { VISIT_COPY, VISIT_LABELS } from './visitCopy';

interface VisitButtonProps {
  partId: string;
  partName: string;
  /** Decides the prompt, and so whether the part's consent must be read first. */
  roleCategory: string | null | undefined;
  /** Whether the go-deeper hint's copy has passed owner review (GOO-978). Tests pass it. */
  hintReviewed?: boolean;
  /** Whether the go-deeper sheet's copy has passed owner review; the hint waits on it. Tests pass it. */
  sheetReviewed?: boolean;
}

/**
 * The Visit's entry on part detail (GOO-609), beside Reflect. A neutral pill, so Reflect keeps
 * the view's one accent.
 *
 * Shown only when the Visit has a prompt to ask. An exile's one prompt is exile-forward, so an
 * exile part shows nothing until its go-deeper consent is read and 'granted', and nothing while
 * that read is in flight (the owner's call). No other part waits on a read. It is not disabled
 * during a take: a Visit never touches the microphone.
 *
 * The go-deeper row below it writes after this read, so its changes arrive through
 * useDepthConsentChange: a revoke hides the Visit at once, and a grant offers it without a reload.
 *
 * In the Visit's place, an exile with no consent gets a one-line hint pointing to the go-deeper
 * row at the bottom of the page (GOO-978), once DEPTH_CONSENT_HINT_COPY_REVIEWED and
 * DEPTH_CONSENT_SHEET_COPY_REVIEWED are both set.
 */
export function VisitButton({
  partId,
  partName,
  roleCategory,
  hintReviewed = DEPTH_CONSENT_HINT_COPY_REVIEWED,
  sheetReviewed = DEPTH_CONSENT_SHEET_COPY_REVIEWED,
}: VisitButtonProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const router = useRouter();
  const needed = visitConsentNeeded(roleCategory);
  const { view, retry } = useKeyedLoad(partId, getPartDepthConsent, USE_SUPABASE && needed);
  const { status: changed, clear: clearChange } = useDepthConsentChange(partId);
  // Consent moves with the part when rows land in this account under the same uid (GOO-523). The
  // read that follows is newer than any change heard before it.
  const accountKey = useJournalStore((s) => accountDataKey(s.uid, s.accountDataGeneration));
  useResetOnAccountChange(
    accountKey,
    useCallback(() => {
      clearChange();
      retry();
    }, [clearChange, retry]),
  );
  const read = consentReadWithChange(consentReadFrom(needed, view), changed);
  const choice = visitPromptChoice(roleCategory, read);

  // The Firebase fallback has no Visit RPCs, so the entry hides, as SuggestNameCard does.
  if (!USE_SUPABASE) return null;
  if (choice.kind !== 'ready') {
    return visitDepthHintShown(roleCategory, read, hintReviewed, DEPTH_CONSENT_COPY_REVIEWED, sheetReviewed) ? (
      <Text style={[type.footnote, styles.hint]}>{DEPTH_CONSENT_HINT_COPY.visitHint}</Text>
    ) : null;
  }

  return (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={() => router.push({ pathname: '/visit/[partId]', params: { partId } })}
      style={styles.button}
      accessibilityRole="button"
      accessibilityLabel={VISIT_LABELS.entry(partName)}
      accessibilityHint={VISIT_COPY.entryHint}
    >
      <GoodPartsIcon name="compass" size={15} color={colors.textSecondary} />
      <Text style={[type.subheadline, styles.label]}>{VISIT_COPY.entryAction}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // SuggestNameCard's neutral pill: surfaceCard under a hairline.
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: HitTarget,
      gap: Spacing.sm,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.surfaceCard,
    },
    // Sized by type.subheadline, as Reflect's label beside it is, so it follows the in-app text
    // size. A bare fontWeight falls back to the system font; pair it with the bold face (GOO-502).
    label: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textPrimary },
    // Its own line under the invitation pills, which wrap in a row.
    hint: { flexBasis: '100%', color: colors.textSecondary },
  });
