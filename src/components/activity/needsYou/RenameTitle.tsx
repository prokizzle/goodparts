import { Text } from 'react-native';
import { useTheme } from '../../../theme/ThemeContext';

/** "Fixer to The Fixer": the current and suggested name as the headline, the joining word muted
 *  like a pair's dot (no arrow glyph: GOO-447). Nested in the caller's Text, which carries the
 *  spoken form (renameTitleLabel). */
export function RenameTitle({ from, to }: { from: string; to: string }) {
  const { colors } = useTheme();
  return (
    <>
      {from} <Text style={{ color: colors.textMuted }}>to</Text> {to}
    </>
  );
}
