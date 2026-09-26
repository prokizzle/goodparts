import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { CrisisResourcesCard } from '../journal/CrisisResourcesCard';
import { SELF_FINDING_COPY } from './selfFindingCopy';
import { SelfFindingHandoff } from './SelfFindingHandoff';

interface SelfFindingSavedPanelProps {
  /** The note as it was saved, or null: it gets the crisis resources an entry would (GOO-760). */
  note: string | null;
  onBackHome: () => void;
}

/**
 * What replaces the closing inputs once a practice is saved (GOO-706), with the way home and an
 * optional Visit with a part (GOO-707).
 */
export function SelfFindingSavedPanel({ note, onBackHome }: SelfFindingSavedPanelProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View style={styles.panel}>
      <Text style={type.title3} accessibilityRole="header">
        {SELF_FINDING_COPY.savedTitle}
      </Text>
      <Text style={[type.body, styles.body]}>{SELF_FINDING_COPY.savedBody}</Text>
      <CrisisResourcesCard texts={[note]} />
      <SelfFindingHandoff note={note} />
      <TouchableOpacity activeOpacity={ActiveOpacity} onPress={onBackHome} accessibilityRole="button" style={styles.back}>
        <Text style={[type.subheadline, styles.backText]}>{SELF_FINDING_COPY.backHome}</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    panel: { marginTop: Spacing.xxl },
    body: { marginTop: Spacing.sm, color: colors.textSecondary },
    back: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start', marginTop: Spacing.lg },
    // The Visit saved panel's way back. A bare fontWeight falls back to the system font; pair it
    // with the loaded bold face (GOO-502).
    backText: { fontFamily: FontFamilies.sansBold, fontWeight: '600', color: colors.accentText },
  });
