import { StyleSheet, Text, View } from 'react-native';
import { JournalEntry } from '../../data/model';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface, SurfaceCard } from '../primitives';
import { formatEntryDate, entrySnippet, entryStatusHint } from './journalEntrySelectors';

interface JournalEntryCardProps {
  entry: JournalEntry;
  onPress?: () => void;
}

export function JournalEntryCard({ entry, onPress }: JournalEntryCardProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const fmt = formatEntryDate(entry.createdAt);
  // No status pill on the feed card (GOO-310) — status filtering moved to the
  // Activity view. Only a still-processing or failed entry gets a quiet inline
  // hint; a completed entry (the common case) shows nothing.
  const hint = entryStatusHint(entry.status);
  const hintColor = hint?.tone === 'error' ? colors.error : colors.textMuted;
  const body = (
    <>
      <View style={styles.entryMetaRow}>
        <Text style={styles.entryMeta}>{fmt.date} · {fmt.time}</Text>
        {hint && <Text style={[styles.statusHint, { color: hintColor }]}>{hint.label}</Text>}
        {onPress && <GoodPartsIcon name="chevronRight" size={15} color={colors.textMuted} />}
      </View>
      {entry.title ? (
        <Text style={styles.entryTitle} numberOfLines={1}>
          {entry.title}
        </Text>
      ) : null}
      <Text
        style={entry.title ? styles.entrySnippetSecondary : styles.entrySnippet}
        numberOfLines={entry.title ? 2 : 3}
      >
        {entrySnippet(entry)}
      </Text>
    </>
  );

  if (!onPress) {
    return (
      <SurfaceCard elevated={false} style={styles.entryCard}>
        {body}
      </SurfaceCard>
    );
  }

  return (
    <PressableSurface
      onPress={onPress}
      elevated={false}
      style={styles.entryCard}
      accessibilityLabel={
        entry.title ? `${entry.title}, journal entry from ${fmt.date}` : `Journal entry from ${fmt.date}`
      }
    >
      {body}
    </PressableSurface>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    entryCard: {
      marginHorizontal: 18,
      marginBottom: 10,
      padding: 15,
      borderRadius: Radius.lg,
    },
    entryMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    entryMeta: {
      flex: 1,
      fontFamily: FontFamilies.sansBold,
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
    },
    statusHint: {
      // GOO-502: italic dropped with the family fix — no DM Sans italic face is
      // loaded, so iOS synthesized an oblique while Android (with the explicit
      // family) would render upright anyway. Bold-only reads the same on both.
      fontFamily: FontFamilies.sansBold,
      fontSize: 11.5,
      fontWeight: '600',
    },
    entryTitle: {
      marginTop: 8,
      fontFamily: FontFamilies.sansBold,
      fontSize: 16,
      fontWeight: '700',
      lineHeight: 21,
      color: colors.textPrimary,
    },
    entrySnippet: {
      marginTop: 8,
      fontSize: 15,
      lineHeight: 22,
      color: colors.textPrimary,
    },
    entrySnippetSecondary: {
      marginTop: 4,
      fontSize: 13.5,
      lineHeight: 19,
      color: colors.textSecondary,
    },
  });
