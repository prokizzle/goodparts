import { StyleSheet, Text } from 'react-native';
import { Colors } from '../../../design-tokens/colors';

interface RecordHeroFooterProps {
  error?: string | null;
  hint?: string | null;
}

export function RecordHeroFooter({ error, hint }: RecordHeroFooterProps) {
  if (error) {
    return <Text style={styles.errorText}>{error}</Text>;
  }
  if (hint) {
    return <Text style={styles.hintText}>{hint}</Text>;
  }
  return null;
}

const styles = StyleSheet.create({
  errorText: {
    marginTop: 12,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.error,
    textAlign: 'center',
  },
  hintText: {
    marginTop: 12,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.accentDeep,
    textAlign: 'center',
  },
});
