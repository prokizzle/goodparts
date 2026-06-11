import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';

interface Props {
  onRetry: () => void;
}

export function LoadingRetry({ onRetry }: Props) {
  return (
    <TouchableOpacity style={styles.retryButton} activeOpacity={0.8} onPress={onRetry}>
      <Text style={styles.retryText}>Try again</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  retryButton: {
    minWidth: 132,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    marginTop: 24,
  },
  retryText: {
    ...Typography.headline,
    color: Colors.textOnPrimary,
  },
});
