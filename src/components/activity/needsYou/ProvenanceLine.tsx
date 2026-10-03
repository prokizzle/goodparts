import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { hitSlopToReach, Spacing } from '../../../design-tokens/spacing';
import { ActiveOpacity } from '../../../design-tokens/interaction';
import { useTheme } from '../../../theme/ThemeContext';
import type { Provenance } from './provenance';

/** Line height of a footnote; the link's slop grows it to a full touch target. */
const LINE = 18;
const LINK_SLOP = hitSlopToReach(LINE * 4, LINE);

/** "From your entry on Oct 3" (a link to the entry), or "Came up on Oct 3" when the source is
 *  unknown. textSecondary, not textMuted: this is information, at caption size (GOO-941). */
export function ProvenanceLine({ provenance }: { provenance: Provenance | null }) {
  const router = useRouter();
  const { colors, type } = useTheme();
  if (!provenance) return null;
  const text = [type.footnote, styles.line, { color: colors.textSecondary }];
  const { entryId } = provenance;
  if (!entryId) {
    return (
      <Text style={text} accessibilityLabel={provenance.accessibilityLabel}>
        {provenance.text}
      </Text>
    );
  }
  return (
    <TouchableOpacity
      onPress={() => router.push({ pathname: '/entry/[id]', params: { id: entryId } })}
      hitSlop={LINK_SLOP}
      activeOpacity={ActiveOpacity}
      accessibilityRole="link"
      accessibilityLabel={provenance.accessibilityLabel}
      style={styles.link}
    >
      <Text style={[text, styles.underline, { color: colors.primary }]}>{provenance.text}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  line: { marginTop: Spacing.xs },
  link: { alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
});
