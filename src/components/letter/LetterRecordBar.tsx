import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { MicrophoneAccess } from '../permissions/MicrophoneAccess';
import { RecordHeroFooter } from '../journal/recordHero/RecordHeroFooter';
import { recordPillFill } from '../journal/promptCards/PromptCard.styles';
import { LETTER_COPY } from './letterCopy';

/** The prompt screen's Record pill height, so the primary actions match. */
const RECORD_BUTTON_HEIGHT = 52;

interface LetterRecordBarProps {
  label: string;
  disabled: boolean;
  /** The microphone is not granted and no take is recording: the grant row explains why. */
  showGrantRow: boolean;
  /** Why this letter's last take failed to save, or null. */
  message: string | null;
  /** The recording flow's own status, as the prompt screen shows it under Record. */
  error: string | null;
  hint: string | null;
  bottomInset: number;
  onRecord: () => void;
  onGranted: () => void;
}

/**
 * A recorded letter's Record (GOO-787), fixed under the scroll area as the prompt screen's is. The
 * take is the app's one recording flow, so its stop lives on the recording sheet, and the take is
 * saved to the journal when it stops.
 */
export function LetterRecordBar({
  label,
  disabled,
  showGrantRow,
  message,
  error,
  hint,
  bottomInset,
  onRecord,
  onGranted,
}: LetterRecordBarProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View style={[styles.bar, { paddingBottom: bottomInset + Spacing.md }]}>
      {showGrantRow ? <MicrophoneAccess onGranted={onGranted} /> : null}
      <TouchableOpacity
        onPress={onRecord}
        disabled={disabled}
        accessibilityState={{ disabled }}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={LETTER_COPY.recordHint}
        activeOpacity={ActiveOpacity}
        style={[styles.record, disabled && styles.recordDisabled]}
      >
        <GoodPartsIcon name="micFill" size={17} color={disabled ? colors.textMuted : colors.accentText} />
        <Text style={[type.headline, styles.recordLabel, disabled && styles.recordLabelDisabled]}>{label}</Text>
      </TouchableOpacity>
      {/* TalkBack reads the live region; VoiceOver has none, so the screen speaks the line on iOS. */}
      {message ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[type.footnote, styles.message]}>
          {message}
        </Text>
      ) : null}
      {showGrantRow ? null : <RecordHeroFooter error={error} hint={hint} />}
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
    record: {
      height: RECORD_BUTTON_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      borderRadius: Radius.pill,
      backgroundColor: recordPillFill(colors.accent),
    },
    recordDisabled: { backgroundColor: colors.hairline },
    // A bare fontWeight falls back to the system font; pair it with the bold face (GOO-502).
    recordLabel: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.accentText },
    recordLabelDisabled: { color: colors.textMuted },
    message: { marginTop: Spacing.sm, color: colors.errorText },
  });
