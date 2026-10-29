import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type StyleProp, type ViewStyle, type ViewInstance } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, hitSlopToReach, Spacing } from '../../design-tokens/spacing';
import { focusAccessibilityLater } from '../../utils/accessibilityFocus';
import { ConsentFullTextSheet } from './ConsentFullTextSheet';
import { CONSENT_LEARN_MORE_LABEL, CONSENT_ROW_LABEL, CONSENT_ROW_SUMMARY, type ConsentKind } from './consentToggleCopy';

const SWITCH_SLOP = hitSlopToReach(51, 31);

export interface ConsentToggleRowProps {
  /** Which disclosure the row grants: its label default and the text "Learn more" opens. */
  kind: ConsentKind;
  /** On or off, as the caller decides it (a draft choice, or the grant in force). */
  value: boolean;
  /** The switch was flipped. The caller records (or drafts) the answer; the row records nothing. */
  onValueChange: (next: boolean) => void;
  /** Holds the switch: while an answer is saved, or while it cannot be known. "Learn more" stays. */
  disabled?: boolean;
  /** One line under the row: state, or why the switch is held. */
  caption?: string | null;
  captionTone?: 'secondary' | 'error';
  /** Overrides the kind's label (CONSENT_ROW_LABEL), e.g. on a compact inline note. */
  label?: string;
  /** Read by screen readers on the switch. */
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * One consent as a toggle row (GOO-918): its label, a one-line verbatim summary of the signed text,
 * a switch, and "Learn more", which opens the disclosure's complete signed text
 * (ConsentFullTextSheet). Presentational: it never grants,
 * revokes or withdraws anything itself, so onboarding (a draft until Continue), Settings (a grant
 * or a withdrawal on each flip) and the inline notes beside gated actions each decide what a flip
 * does. Opening and closing the text never answers.
 */
export function ConsentToggleRow({
  kind,
  value,
  onValueChange,
  disabled = false,
  caption,
  captionTone = 'secondary',
  label = CONSENT_ROW_LABEL[kind],
  accessibilityHint,
  style,
}: ConsentToggleRowProps) {
  const { colors, type } = useTheme();
  const [open, setOpen] = useState(false);
  const [closedCount, setClosedCount] = useState(0);
  const linkRef = useRef<ViewInstance>(null);

  // After the sheet closes, focus returns to the link that opened it, not to a control now gone.
  useEffect(() => (closedCount > 0 ? focusAccessibilityLater(linkRef) : undefined), [closedCount]);

  const close = () => {
    setOpen(false);
    setClosedCount((n) => n + 1);
  };

  return (
    <View style={style}>
      <View style={styles.row}>
        <View style={styles.copy}>
          <Text style={[type.body, { color: colors.textPrimary }]}>{label}</Text>
          <Text style={[type.caption, { color: colors.textSecondary }]}>{CONSENT_ROW_SUMMARY[kind]}</Text>
          <Pressable
            ref={linkRef}
            accessibilityRole="link"
            accessibilityLabel={`${CONSENT_LEARN_MORE_LABEL}: ${label}`}
            accessibilityHint="Shows the full text you agree to"
            onPress={() => setOpen(true)}
            style={({ pressed }) => [styles.link, pressed && styles.pressed]}
          >
            <Text style={[type.footnote, styles.linkText, { color: colors.primary }]}>{CONSENT_LEARN_MORE_LABEL}</Text>
          </Pressable>
        </View>
        <Switch
          value={value}
          onValueChange={onValueChange}
          disabled={disabled}
          accessibilityRole="switch"
          accessibilityLabel={label}
          accessibilityHint={accessibilityHint}
          hitSlop={SWITCH_SLOP}
          trackColor={{ false: colors.switchTrackOff, true: colors.primary }}
          thumbColor={colors.switchThumb}
          ios_backgroundColor={colors.switchTrackOff}
        />
      </View>
      {caption ? (
        <Text style={[type.caption, { color: captionTone === 'error' ? colors.errorText : colors.textSecondary }]}>
          {caption}
        </Text>
      ) : null}
      <ConsentFullTextSheet kind={kind} visible={open} onClose={close} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  copy: { flex: 1 },
  // A link, not a button: underlined, with a full-size touch target.
  link: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
});
