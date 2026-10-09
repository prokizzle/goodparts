import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import type { ReflectSubject } from '../../data/reflectSubject';
import { ReflectButton } from '../ReflectButton';
import { CrisisResourcesCard } from '../journal/CrisisResourcesCard';
import { detectCrisisSignal } from '../../services/crisisSignal';
import { VISIT_COPY } from './visitCopy';

interface VisitSavedPanelProps {
  /** The part the Visit was with: Reflect opens on it. */
  subject: ReflectSubject;
  /** The note as it was saved, or null: it gets the crisis resources an entry would. */
  note: string | null;
  onBackToPart: () => void;
  /**
   * A Visit opened from a system edge offers the guarded part next (GOO-979), or null. The user
   * starts it; nothing auto-starts. A note that reads as crisis withholds it.
   */
  offer?: { label: string; onPress: () => void } | null;
}

/**
 * What replaces the stance and the note once a Visit is saved (GOO-609): where it went, and an
 * offer to say more out loud through the existing Reflect button. Reflect only opens the record
 * sheet; the microphone is reached from there, and only if the user records.
 *
 * A note that reads as crisis gets the entry screen's reviewed crisis resources, ahead of the
 * offer to say more (GOO-760). The card decides for itself and renders nothing otherwise. The
 * same check withholds the guarded-part offer: right after the crisis resources is no time to
 * invite the user toward another part.
 */
export function VisitSavedPanel({ subject, note, onBackToPart, offer = null }: VisitSavedPanelProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const shownOffer = offer && !detectCrisisSignal([note]).detected ? offer : null;
  return (
    <View style={styles.panel}>
      <Text style={type.title3} accessibilityRole="header">
        {VISIT_COPY.savedTitle}
      </Text>
      <Text style={[type.body, styles.body]}>{VISIT_COPY.savedBody}</Text>
      <CrisisResourcesCard texts={[note]} />
      {shownOffer ? (
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={shownOffer.onPress} accessibilityRole="button" style={styles.back}>
          <Text style={[type.subheadline, styles.backText, { color: colors.accentText }]}>{shownOffer.label}</Text>
        </TouchableOpacity>
      ) : null}
      <Text style={[type.subheadline, styles.lead]}>{VISIT_COPY.reflectLead}</Text>
      <ReflectButton subject={subject} style={styles.reflect} />
      <TouchableOpacity
        activeOpacity={ActiveOpacity}
        onPress={onBackToPart}
        accessibilityRole="button"
        style={styles.back}
      >
        <Text style={[type.subheadline, styles.backText, { color: colors.accentText }]}>{VISIT_COPY.backToPart}</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    panel: { marginTop: Spacing.xxl },
    body: { marginTop: Spacing.sm, color: colors.textSecondary },
    lead: { marginTop: Spacing.xl, color: colors.textSecondary },
    reflect: { marginTop: Spacing.md, alignSelf: 'flex-start' },
    back: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start', marginTop: Spacing.lg },
    // Sized by type.subheadline, as the Save bar's way back is. A bare fontWeight falls back to the
    // system font; pair it with the loaded bold face (GOO-502).
    backText: { fontFamily: FontFamilies.sansBold, fontWeight: '600' },
  });
