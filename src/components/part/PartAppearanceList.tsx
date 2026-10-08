import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FontFamilies, Typography } from '../../design-tokens/typography';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { useTheme } from '../../theme/ThemeContext';
import { PressableSurface } from '../primitives';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { partStanceLabel } from '../partStanceLabel';
import { ImportedTag } from '../journalImport/ImportedTag';
import { appearanceToggle, appearanceWindow } from './appearanceWindow';
import { appearanceOpenLabel, appearancesByWhenWritten, appearanceWhen } from './appearanceProvenance';

export type PartAppearance = {
  entryId: string;
  quote: string | null;
  sentiment: number | null;
  // Raw server value (GOO-377), not narrowed to the five-word vocabulary here —
  // partStanceLabel is the only thing that decides whether it can be shown.
  stance: string | null;
  createdAt: string | null;
  /** `entries.source`; 'import' marks imported past writing (GOO-784, GOO-621). */
  source?: string;
  /** `entries.occurred_at`: when imported writing says it happened. */
  occurredAt?: string;
};

type Props = {
  appearances: readonly PartAppearance[];
  /** The load limit; reaching it adds a "most recent" note under the full list. */
  cap: number;
  onOpen: (entryId: string) => void;
};

/**
 * The quotes under "Where it showed up" on part detail. Previews the first few and keeps the
 * rest behind a Show all toggle (GOO-987), so the Going deeper checkbox below (GOO-978) is not
 * pushed far down. Collapsed every time the screen opens: on mount (the parent keys it by part
 * id), and again whenever the screen loses focus, because the part route stays mounted under a
 * pushed entry and Back would otherwise return to the expanded list.
 */
export function PartAppearanceList({ appearances, cap, onOpen }: Props) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const [expanded, setExpanded] = useState(false);
  // Collapse on blur rather than on focus, so the reset happens out of sight and the list never
  // flashes expanded on the way back.
  useFocusEffect(useCallback(() => () => setExpanded(false), []));
  // By when each was written, so a quote from imported writing kept today does not lead.
  const view = appearanceWindow(appearancesByWhenWritten(appearances), expanded);
  const toggle = appearanceToggle(view.total, expanded);
  // Under a collapsed preview the note would describe rows the reader cannot see.
  const showCapNote = appearances.length >= cap && (expanded || !view.canToggle);

  return (
    <View style={styles.list}>
      {view.visible.map((a, i) => (
        <AppearanceRow key={`${a.entryId}-${i}`} appearance={a} onOpen={onOpen} styles={styles} mutedColor={colors.textMuted} />
      ))}
      {view.canToggle ? (
        // One element whose label and state change in place, so screen-reader focus stays on it.
        <TouchableOpacity
          testID="appearance-toggle"
          activeOpacity={ActiveOpacity}
          onPress={() => setExpanded((v) => !v)}
          style={styles.toggle}
          accessibilityRole="button"
          accessibilityLabel={toggle.accessibilityLabel}
          accessibilityState={{ expanded }}
        >
          <Text style={styles.toggleText}>{toggle.label}</Text>
        </TouchableOpacity>
      ) : null}
      {showCapNote ? <Text style={[type.caption, styles.cap]}>{`Showing the ${cap} most recent.`}</Text> : null}
    </View>
  );
}

type Styles = ReturnType<typeof makeStyles>;

function AppearanceRow({
  appearance: a,
  onOpen,
  styles,
  mutedColor,
}: {
  appearance: PartAppearance;
  onOpen: (entryId: string) => void;
  styles: Styles;
  mutedColor: string;
}) {
  const when = appearanceWhen(a);
  const { dateLabel, imported } = when;
  // How the user was meeting this part in that entry, when we have it. Null (historical row,
  // unset, or a value outside the vocabulary) drops the chip entirely (GOO-377).
  const stanceLabel = partStanceLabel(a.stance);
  const openLabel = appearanceOpenLabel(when);
  return (
    <PressableSurface
      elevated={false}
      style={styles.appearance}
      onPress={() => onOpen(a.entryId)}
      // The row is one accessibility element, so the chip's own text would never be
      // announced; it goes in the row's label instead.
      accessibilityLabel={stanceLabel ? `${openLabel}. How you met this part: ${stanceLabel}.` : openLabel}
    >
      <View style={styles.meta}>
        <Text style={styles.date}>{dateLabel ?? 'Entry'}</Text>
        <GoodPartsIcon name="chevronRight" size={15} color={mutedColor} />
      </View>
      {imported ? <ImportedTag style={styles.imported} /> : null}
      {a.quote ? <Text style={styles.quote} numberOfLines={3}>{`“${a.quote}”`}</Text> : null}
      {stanceLabel ? (
        <View style={styles.stance}>
          <Text style={styles.stanceText}>{stanceLabel}</Text>
        </View>
      ) : null}
    </PressableSurface>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    list: { gap: Spacing.sm },
    appearance: { padding: Spacing.md, borderRadius: Radius.lg, minHeight: HitTarget, justifyContent: 'center' },
    meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    date: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    // A text-weight control, left-aligned under the rows like the screen's other quiet actions.
    toggle: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: Spacing.md },
    toggleText: { fontFamily: Typography.headline.fontFamily, fontSize: 14, color: colors.accentText },
    cap: { textAlign: 'center', paddingTop: Spacing.xs },
    imported: { marginTop: Spacing.xs },
    // One tone for all five stances. The vocabulary is roughly ordered, so a colour ramp across
    // it would read as a scale — and GOO-377 forbids anything that turns the label back into a
    // number. alignSelf keeps the pill the width of its word.
    stance: {
      alignSelf: 'flex-start',
      marginTop: Spacing.sm,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: Radius.pill,
      backgroundColor: colors.surface,
    },
    stanceText: {
      fontFamily: Typography.captionBold.fontFamily,
      fontSize: 11.5,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    quote: {
      marginTop: Spacing.sm,
      fontFamily: Typography.body.fontFamily,
      fontSize: 14,
      lineHeight: 20,
      fontStyle: 'italic',
      color: colors.textSecondary,
    },
  });
