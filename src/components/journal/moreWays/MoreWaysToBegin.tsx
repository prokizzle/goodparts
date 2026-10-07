import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { HitTarget, Radius, Spacing } from '../../../design-tokens/spacing';
import { FontFamilies } from '../../../design-tokens/typography';
import { useTheme } from '../../../theme/ThemeContext';
import { USE_SUPABASE } from '../../../supabase/config';
import { focusAccessibilityLater } from '../../../utils/accessibilityFocus';
import { GoodPartsIcon } from '../../GoodPartsIcon';
import { ASK_JOURNAL_ENABLED } from '../../recall/askJournalFlag';
import { MoreWaysSheet } from './MoreWaysSheet';
import { MORE_WAYS_COPY, moreWaysEntries, type MoreWaysEntry } from './moreWaysEntries';

/**
 * One quiet row under Speak freely (GOO-977) that opens the ways to begin that are not a
 * recording: the self-finding practice (GOO-706), Ask your journal (GOO-788) and the unsent
 * letter (GOO-787). Never disabled during a take or without mic access: none of them records.
 * Hidden when none is offered (the Firebase fallback).
 */
export function MoreWaysToBegin() {
  const { colors } = useTheme();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<View>(null);
  const headingRef = useRef<Text>(null);
  // Set by a dismissal: focus goes back to the row. Choosing an entry leaves focus to the
  // screen it pushes, rather than pulling it to a row that screen now covers.
  const returnFocus = useRef(false);

  useEffect(() => {
    if (open) return focusAccessibilityLater(headingRef);
    if (!returnFocus.current) return undefined;
    returnFocus.current = false;
    return focusAccessibilityLater(triggerRef);
  }, [open]);

  const entries = moreWaysEntries({ useSupabase: USE_SUPABASE, askJournalEnabled: ASK_JOURNAL_ENABLED });
  if (entries.length === 0) return null;
  const styles = makeStyles(colors);

  const dismiss = () => {
    returnFocus.current = true;
    setOpen(false);
  };
  const choose = (entry: MoreWaysEntry) => {
    setOpen(false);
    router.push(entry.route);
  };

  return (
    <>
      <Pressable
        ref={triggerRef}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={MORE_WAYS_COPY.trigger}
        accessibilityHint={MORE_WAYS_COPY.triggerHint}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      >
        <Text style={styles.label}>{MORE_WAYS_COPY.trigger}</Text>
        <GoodPartsIcon name="chevronRight" size={14} color={colors.textSecondary} />
      </Pressable>
      <MoreWaysSheet visible={open} entries={entries} headingRef={headingRef} onChoose={choose} onDismiss={dismiss} />
    </>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // The quiet secondary row the three entries used to wear, now alone under the pill.
    row: {
      alignSelf: 'center',
      minHeight: HitTarget,
      marginTop: Spacing.sm,
      paddingHorizontal: Spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      borderRadius: Radius.lg,
    },
    // A fill change, the surfaces' press language (GOO-440).
    rowPressed: { backgroundColor: colors.surfacePressed },
    // A bare fontWeight falls back to the system font; pair it with the loaded bold face (GOO-502).
    label: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  });
