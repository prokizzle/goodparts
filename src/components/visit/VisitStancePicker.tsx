import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { PART_STANCE_PICKER_ORDER, type PartStance } from '../../data/partStances';
import { partStanceLabel } from '../partStanceLabel';
import { VISIT_COPY } from './visitCopy';

interface VisitStancePickerProps {
  value: PartStance | null;
  /** Read-only once a save has gone out: the sent payload is frozen (visitDraft.ts). */
  locked: boolean;
  /** Tapping the chosen word again clears it (withStanceTapped). */
  onTap: (stance: PartStance) => void;
}

/**
 * How the user is meeting the part right now, as one optional word (GOO-609, GOO-377).
 *
 * A radio group in one tone, in alphabetical order: the vocabulary runs roughly from blended to
 * compassionate, so a colour ramp or that order would read as a scale to climb. The chosen word
 * is marked by its outline alone.
 */
export function VisitStancePicker({ value, locked, onTap }: VisitStancePickerProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={VISIT_COPY.stanceHeading} style={styles.group}>
      {PART_STANCE_PICKER_ORDER.map((stance) => {
        const checked = value === stance;
        return (
          <TouchableOpacity
            key={stance}
            activeOpacity={ActiveOpacity}
            onPress={() => onTap(stance)}
            disabled={locked}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled: locked }}
            accessibilityHint={checked && !locked ? VISIT_COPY.stanceClearHint : undefined}
            style={[styles.chip, checked && styles.chipChecked, locked && styles.chipLocked]}
          >
            <Text style={[type.callout, styles.label, checked && styles.labelChecked]}>{partStanceLabel(stance)}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    group: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    chip: {
      minHeight: HitTarget,
      justifyContent: 'center',
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.hairlineStrong,
      backgroundColor: colors.surfaceCard,
    },
    // The part screen's stance chip fill, with an ink outline: the same for every word.
    chipChecked: { borderColor: colors.textPrimary, backgroundColor: colors.surface },
    chipLocked: { opacity: 0.6 },
    // Sized by type.callout, so the words follow the in-app text size. A bare fontWeight falls
    // back to the system font; pair it with the loaded bold face (GOO-502).
    label: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.textSecondary },
    labelChecked: { color: colors.textPrimary },
  });
