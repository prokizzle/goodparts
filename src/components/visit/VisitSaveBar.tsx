import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { recordPillFill } from '../journal/promptCards/PromptCard.styles';
import type { VisitFooter } from './visitPhase';
import { VISIT_COPY } from './visitCopy';

/** The prompt screen's Record pill height, so the two primary actions match. */
const SAVE_BUTTON_HEIGHT = 52;

interface VisitSaveBarProps {
  footer: VisitFooter;
  bottomInset: number;
  onSave: () => void;
  onBackToPart: () => void;
  /** The way back's words: the part, or home for a self-finding practice (GOO-706). */
  backLabel?: string;
}

/**
 * The Visit's Save (GOO-609), fixed under the scroll area as the prompt screen's Record is, so it
 * stays one tap away however long the note runs. Why a save failed shows directly under it, and
 * after a refusal a retry cannot clear, the way back replaces the way forward (visitFooter).
 */
export function VisitSaveBar({
  footer,
  bottomInset,
  onSave,
  onBackToPart,
  backLabel = VISIT_COPY.backToPart,
}: VisitSaveBarProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const disabled = footer.saveDisabled;
  return (
    <View style={[styles.bar, { paddingBottom: bottomInset + Spacing.md }]}>
      <TouchableOpacity
        onPress={onSave}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled, busy: footer.busy }}
        activeOpacity={ActiveOpacity}
        style={[styles.save, disabled && styles.saveDisabled]}
      >
        <Text style={[type.headline, styles.saveLabel, disabled && styles.saveLabelDisabled]}>{footer.saveLabel}</Text>
      </TouchableOpacity>
      {/* TalkBack reads the live region; VoiceOver has none, so the screen speaks the line on iOS
          (LockScreenRecording splits it the same way). */}
      {footer.message ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[type.footnote, styles.message]}>
          {footer.message}
        </Text>
      ) : null}
      {footer.showBackToPart ? (
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={onBackToPart}
          accessibilityRole="button"
          style={styles.back}
        >
          <Text style={[type.subheadline, styles.backText]}>{backLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    bar: {
      paddingHorizontal: Spacing.screenHorizontal,
      paddingTop: Spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.hairline,
      backgroundColor: colors.background,
    },
    // The prompt screen's tinted pill at full width: white on accentDeep is under AA for a text
    // label in light mode (GOO-437).
    save: {
      height: SAVE_BUTTON_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.pill,
      backgroundColor: recordPillFill(colors.accent),
    },
    saveDisabled: { backgroundColor: colors.hairline },
    // The labels are sized by type.headline and type.subheadline, so they follow the in-app text
    // size. A bare fontWeight falls back to the system font; pair it with the bold face (GOO-502).
    saveLabel: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.accentText },
    saveLabelDisabled: { color: colors.textMuted },
    message: { marginTop: Spacing.sm, color: colors.errorText },
    back: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start' },
    backText: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.accentText },
  });
